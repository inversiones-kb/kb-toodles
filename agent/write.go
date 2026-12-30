package main

// Writes to ADN, the narrow exception to the read-only rule (project CLAUDE.md).
//
//	POST /write/arm  {minutes, ts, sig}               opens (or with 0 closes) the write window
//	POST /write      {sql, params, mode, max_rows,    runs ONE UPDATE/INSERT, signed by the app
//	                  ts, sig}
//	POST /write/batch {statements, ts, sig}           several of them, all or nothing
//
// Barriers: writes are closed unless a signed /write/arm opened a window (max 60
// min, memory only: a restart closes it); same api_key + HMAC as /query, over a
// scope string that includes mode and max_rows, so a /query signature can't be
// replayed here; one statement, UPDATE or INSERT only (no DELETE/DDL, ever: that
// needs a new binary on purpose); a row cap that rolls back anything bigger; mode
// "preview" runs it and rolls back, so the app shows the exact effect first (ADN's
// AUDITOR tables are MyISAM and keep a row even for a rolled-back statement); every
// applied statement is appended to write.log next to config.json.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	hardMaxRows   = 1000
	maxArmMinutes = 60
)

var (
	writeMu    sync.Mutex // one write at a time, also guards armedUntil
	armedUntil time.Time
	// ponytail: keyword blacklist over the lowercased text; the real gates are the
	// signature and the UPDATE/INSERT prefix. Tighten if a legit statement needs these words.
	forbidden = regexp.MustCompile(`\b(delete|drop|truncate|alter|create|grant|revoke|call|handler|rename|outfile|dumpfile|load_file|load)\b|replace\s+into`)
)

func isArmed(now time.Time) bool {
	writeMu.Lock()
	defer writeMu.Unlock()
	return now.Before(armedUntil)
}

type armRequest struct {
	Minutes int    `json:"minutes"`
	TS      int64  `json:"ts"`
	Sig     string `json:"sig"`
}

type writeRequest struct {
	SQL     string          `json:"sql"`
	Params  json.RawMessage `json:"params"` // raw: the signature covers these exact bytes
	Mode    string          `json:"mode"`   // "preview" or "apply"
	MaxRows int             `json:"max_rows"`
	TS      int64           `json:"ts"`
	Sig     string          `json:"sig"`
}

func writeScope(r writeRequest) string {
	return fmt.Sprintf("write|%s|%d|%s", r.Mode, r.MaxRows, r.SQL)
}

// checkWrite validates signature, freshness and statement shape (not the armed window).
func checkWrite(r writeRequest, secret string, now time.Time) error {
	if err := verifySig(secret, r.TS, writeScope(r), r.Params, r.Sig, now); err != nil {
		return err
	}
	if r.Mode != "preview" && r.Mode != "apply" {
		return errors.New("mode must be preview or apply")
	}
	if r.MaxRows < 1 || r.MaxRows > hardMaxRows {
		return fmt.Errorf("max_rows must be 1 to %d", hardMaxRows)
	}
	return checkStatement(r.SQL)
}

// checkStatement: one UPDATE or INSERT, nothing destructive.
func checkStatement(sqlText string) error {
	s := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(sqlText), ";"))
	l := strings.ToLower(s)
	if strings.Contains(s, ";") {
		return errors.New("multiple statements not allowed")
	}
	if !strings.HasPrefix(l, "update ") && !strings.HasPrefix(l, "insert ") {
		return errors.New("only UPDATE or INSERT allowed")
	}
	if forbidden.MatchString(l) {
		return errors.New("statement uses a forbidden keyword")
	}
	return nil
}

func checkArm(r armRequest, secret string, now time.Time) error {
	if err := verifySig(secret, r.TS, fmt.Sprintf("arm|%d", r.Minutes), []byte("[]"), r.Sig, now); err != nil {
		return err
	}
	if r.Minutes < 0 || r.Minutes > maxArmMinutes {
		return fmt.Errorf("minutes must be 0 to %d", maxArmMinutes)
	}
	return nil
}

func authed(w http.ResponseWriter, r *http.Request, apiKey string) bool {
	if r.Method != http.MethodPost {
		writeJSONError(w, http.StatusMethodNotAllowed, "POST only")
		return false
	}
	if key := r.Header.Get("x-ingest-key"); key == "" || key != apiKey {
		writeJSONError(w, http.StatusUnauthorized, "Unauthorized")
		return false
	}
	return true
}

func handleArm(apiKey, secret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r, apiKey) {
			return
		}
		var req armRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequestBody)).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		if err := checkArm(req, secret, time.Now()); err != nil {
			writeJSONError(w, http.StatusForbidden, err.Error())
			return
		}
		writeMu.Lock()
		armedUntil = time.Now().Add(time.Duration(req.Minutes) * time.Minute)
		until := armedUntil
		writeMu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"success": true, "armed_until": until.Format(time.RFC3339), "armed": req.Minutes > 0})
	}
}

func handleWrite(db *sql.DB, apiKey, secret, logPath string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r, apiKey) {
			return
		}
		var req writeRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequestBody)).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		if err := checkWrite(req, secret, time.Now()); err != nil {
			writeJSONError(w, http.StatusForbidden, err.Error())
			return
		}
		var params []any
		if len(req.Params) > 0 {
			if err := json.Unmarshal(req.Params, &params); err != nil {
				writeJSONError(w, http.StatusBadRequest, "params must be a JSON array")
				return
			}
		}

		writeMu.Lock()
		defer writeMu.Unlock()
		if !time.Now().Before(armedUntil) {
			writeJSONError(w, http.StatusLocked, "writes are closed: arm them first")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
		defer cancel()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		defer tx.Rollback()
		res, err := tx.ExecContext(ctx, req.SQL, params...)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		affected, _ := res.RowsAffected()
		lastID, _ := res.LastInsertId()
		if affected > int64(req.MaxRows) {
			writeJSONError(w, http.StatusConflict, fmt.Sprintf("affects %d rows, over the %d cap: rolled back", affected, req.MaxRows))
			return
		}
		if req.Mode == "apply" {
			if err := tx.Commit(); err != nil {
				writeJSONError(w, http.StatusInternalServerError, err.Error())
				return
			}
			appendLog(logPath, req, affected)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"success": true, "mode": req.Mode, "affected": affected, "last_insert_id": lastID})
	}
}

// POST /write/batch {statements:[{sql,params,rows}], ts, sig}: several UPDATE/INSERT in ONE transaction,
// for things ADN keeps in more than one table (a new product is seven). Same barriers as /write; each
// statement must affect exactly `rows` rows or nothing is kept.
const maxBatch = 20

type batchRequest struct {
	Statements json.RawMessage `json:"statements"` // raw: the signature covers these exact bytes
	TS         int64           `json:"ts"`
	Sig        string          `json:"sig"`
}

type statement struct {
	SQL    string `json:"sql"`
	Params []any  `json:"params"`
	Rows   int64  `json:"rows"`
}

func checkBatch(r batchRequest, secret string, now time.Time) ([]statement, error) {
	if err := verifySig(secret, r.TS, "batch", r.Statements, r.Sig, now); err != nil {
		return nil, err
	}
	var list []statement
	if err := json.Unmarshal(r.Statements, &list); err != nil {
		return nil, errors.New("statements must be a JSON array")
	}
	if len(list) < 1 || len(list) > maxBatch {
		return nil, fmt.Errorf("1 to %d statements", maxBatch)
	}
	for _, s := range list {
		if err := checkStatement(s.SQL); err != nil {
			return nil, err
		}
		if s.Rows < 1 || s.Rows > hardMaxRows {
			return nil, fmt.Errorf("rows must be 1 to %d", hardMaxRows)
		}
	}
	return list, nil
}

func handleBatch(db *sql.DB, apiKey, secret, logPath string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r, apiKey) {
			return
		}
		var req batchRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequestBody)).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		list, err := checkBatch(req, secret, time.Now())
		if err != nil {
			writeJSONError(w, http.StatusForbidden, err.Error())
			return
		}

		writeMu.Lock()
		defer writeMu.Unlock()
		if !time.Now().Before(armedUntil) {
			writeJSONError(w, http.StatusLocked, "writes are closed: arm them first")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
		defer cancel()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		defer tx.Rollback()
		for i, s := range list {
			res, err := tx.ExecContext(ctx, s.SQL, s.Params...)
			if err != nil {
				writeJSONError(w, http.StatusInternalServerError, fmt.Sprintf("statement %d: %v (rolled back)", i+1, err))
				return
			}
			if n, _ := res.RowsAffected(); n != s.Rows {
				writeJSONError(w, http.StatusConflict, fmt.Sprintf("statement %d affects %d rows, expected %d: rolled back", i+1, n, s.Rows))
				return
			}
		}
		if err := tx.Commit(); err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		for _, s := range list {
			params, _ := json.Marshal(s.Params)
			appendLog(logPath, writeRequest{SQL: s.SQL, Params: params}, s.Rows)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"success": true})
	}
}

func appendLog(path string, r writeRequest, affected int64) {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	line, _ := json.Marshal(map[string]any{"at": time.Now().Format(time.RFC3339), "sql": r.SQL, "params": json.RawMessage(r.Params), "affected": affected})
	f.Write(append(line, '\n'))
}
