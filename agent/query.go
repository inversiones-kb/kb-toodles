package main

// POST /query: runs one read-only SQL statement that the Next.js app signed.
// The SQL lives in the app's repo, so changing a query never needs a new
// binary on the master machines. Two barriers besides the DB user's own
// SELECT-only grants: an HMAC signature (a leaked api_key alone cannot run
// arbitrary SQL) and a SELECT/WITH-only, single-statement check.

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	maxQueryRows   = 50000
	queryTimeout   = 30 * time.Second
	maxSkew        = 60 * time.Second
	maxRequestBody = 1 << 20
)

type queryRequest struct {
	SQL string `json:"sql"`
	// Kept as raw JSON: the signature covers these exact bytes, so Go never
	// re-serializes them (Go and JS escape strings differently).
	Params json.RawMessage `json:"params"`
	TS     int64           `json:"ts"`
	Sig    string          `json:"sig"`
}

func sign(secret string, ts int64, sqlText string, params []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "%d\n%s\n%s", ts, sqlText, params)
	return hex.EncodeToString(mac.Sum(nil))
}

// checkQuery validates freshness, signature and statement shape.
// ponytail: rejects any ';' (even inside a string literal) and only checks
// the leading keyword; the signature is the real gate. Parse properly only
// if a legit query ever needs a literal ';'.
func checkQuery(req queryRequest, secret string, now time.Time) error {
	if err := verifySig(secret, req.TS, req.SQL, req.Params, req.Sig, now); err != nil {
		return err
	}
	s := strings.TrimSpace(req.SQL)
	s = strings.TrimSpace(strings.TrimSuffix(s, ";"))
	l := strings.ToLower(s)
	if strings.Contains(s, ";") {
		return errors.New("multiple statements not allowed")
	}
	if !strings.HasPrefix(l, "select") && !strings.HasPrefix(l, "with") {
		return errors.New("only SELECT/WITH allowed")
	}
	return nil
}

// verifySig checks freshness and the HMAC over ts, text and params.
func verifySig(secret string, ts int64, text string, params []byte, sig string, now time.Time) error {
	skew := now.Sub(time.Unix(ts, 0))
	if skew > maxSkew || skew < -maxSkew {
		return errors.New("stale timestamp")
	}
	want, err := hex.DecodeString(sig)
	if err != nil || !hmac.Equal(want, mustDecode(sign(secret, ts, text, params))) {
		return errors.New("bad signature")
	}
	return nil
}

func mustDecode(h string) []byte {
	b, _ := hex.DecodeString(h)
	return b
}

// numericValue converts DB numeric columns to float64: with
// interpolateParams (text protocol) the driver returns every value as bytes.
func numericValue(typeName string, b []byte) any {
	t := strings.ToUpper(typeName)
	if strings.Contains(t, "INT") || strings.Contains(t, "DECIMAL") ||
		strings.Contains(t, "DOUBLE") || strings.Contains(t, "FLOAT") {
		if f, err := strconv.ParseFloat(string(b), 64); err == nil {
			return f
		}
	}
	return string(b)
}

func handleQuery(db *sql.DB, apiKey, secret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSONError(w, http.StatusMethodNotAllowed, "POST only")
			return
		}
		if key := r.Header.Get("x-ingest-key"); key == "" || key != apiKey {
			writeJSONError(w, http.StatusUnauthorized, "Unauthorized")
			return
		}
		var req queryRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequestBody)).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		if err := checkQuery(req, secret, time.Now()); err != nil {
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

		ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
		defer cancel()
		rows, err := db.QueryContext(ctx, req.SQL, params...)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		defer rows.Close()

		cols, _ := rows.Columns()
		types, _ := rows.ColumnTypes()
		out := []map[string]any{}
		for rows.Next() {
			if len(out) >= maxQueryRows {
				writeJSONError(w, http.StatusRequestEntityTooLarge, "too many rows")
				return
			}
			vals := make([]any, len(cols))
			ptrs := make([]any, len(cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				writeJSONError(w, http.StatusInternalServerError, err.Error())
				return
			}
			row := make(map[string]any, len(cols))
			for i, c := range cols {
				if b, ok := vals[i].([]byte); ok {
					row[c] = numericValue(types[i].DatabaseTypeName(), b)
				} else {
					row[c] = vals[i]
				}
			}
			out = append(out, row)
		}
		if err := rows.Err(); err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"success": true, "rows": out})
	}
}
