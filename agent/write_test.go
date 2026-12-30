package main

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

func TestCheckWrite(t *testing.T) {
	const secret = "s3cret"
	now := time.Unix(1_800_000_000, 0)
	params := []byte(`["B","010001","A"]`)
	mk := func(sqlText, mode string, max int, ts int64) writeRequest {
		r := writeRequest{SQL: sqlText, Params: params, Mode: mode, MaxRows: max, TS: ts}
		r.Sig = sign(secret, ts, writeScope(r), params)
		return r
	}
	up := "UPDATE adn_productos SET PDT_DESCRIPCION = ? WHERE PDT_CODIGO = ? AND PDT_DESCRIPCION = ?"
	good := mk(up, "apply", 10, now.Unix())
	tampered := good
	tampered.MaxRows = 1000 // bigger cap than the one signed
	flipped := good
	flipped.Mode = "preview"
	cases := []struct {
		name string
		req  writeRequest
		ok   bool
	}{
		{"update", good, true},
		{"insert preview", mk("INSERT INTO t (a) VALUES (?)", "preview", 5, now.Unix()), true},
		{"function replace is fine", mk("UPDATE t SET a = REPLACE(a, 'x', 'y') WHERE b = ?", "apply", 5, now.Unix()), true},
		{"stale", mk(up, "apply", 10, now.Unix()-3600), false},
		{"select", mk("SELECT 1", "apply", 10, now.Unix()), false},
		{"delete", mk("DELETE FROM t", "apply", 10, now.Unix()), false},
		{"stacked", mk(up+"; DROP TABLE t", "apply", 10, now.Unix()), false},
		{"delete in subquery", mk("UPDATE t SET a = 1 WHERE b IN (SELECT 1) OR 1=1 -- delete", "apply", 10, now.Unix()), false},
		{"replace into", mk("INSERT INTO t SELECT 1 UNION REPLACE INTO u VALUES (1)", "apply", 10, now.Unix()), false},
		{"outfile", mk("INSERT INTO t SELECT 1 INTO OUTFILE 'x'", "apply", 10, now.Unix()), false},
		{"bad mode", mk(up, "drop", 10, now.Unix()), false},
		{"no cap", mk(up, "apply", 0, now.Unix()), false},
		{"cap too big", mk(up, "apply", 5000, now.Unix()), false},
		{"cap tampered", tampered, false},
		{"mode flipped", flipped, false},
		{"query signature", writeRequest{SQL: up, Params: params, Mode: "apply", MaxRows: 10, TS: now.Unix(), Sig: sign(secret, now.Unix(), up, params)}, false},
	}
	for _, c := range cases {
		if err := checkWrite(c.req, secret, now); (err == nil) != c.ok {
			t.Errorf("%s: ok=%v, err=%v", c.name, c.ok, err)
		}
	}
}

func TestCheckArm(t *testing.T) {
	const secret = "s3cret"
	now := time.Unix(1_800_000_000, 0)
	mk := func(min int, ts int64) armRequest {
		return armRequest{Minutes: min, TS: ts, Sig: sign(secret, ts, "arm|"+itoa(min), []byte("[]"))}
	}
	if checkArm(mk(15, now.Unix()), secret, now) != nil || checkArm(mk(0, now.Unix()), secret, now) != nil {
		t.Error("valid arm rejected")
	}
	if checkArm(mk(61, now.Unix()), secret, now) == nil || checkArm(mk(-1, now.Unix()), secret, now) == nil {
		t.Error("out of range accepted")
	}
	if checkArm(mk(15, now.Unix()-3600), secret, now) == nil {
		t.Error("stale accepted")
	}
	r := mk(15, now.Unix())
	r.Minutes = 60
	if checkArm(r, secret, now) == nil {
		t.Error("minutes tampered")
	}
}

func itoa(n int) string { return fmt.Sprint(n) }

func TestCheckBatch(t *testing.T) {
	now := time.Now()
	make := func(statements string) batchRequest {
		return batchRequest{Statements: json.RawMessage(statements), TS: now.Unix(), Sig: sign("s", now.Unix(), "batch", []byte(statements))}
	}
	if _, err := checkBatch(make(`[{"sql":"INSERT INTO a SELECT 1","rows":1},{"sql":"update a set b=?","params":[1],"rows":1}]`), "s", now); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{`[]`, `[{"sql":"DELETE FROM a","rows":1}]`, `[{"sql":"insert into a values(1)","rows":1},{"sql":"drop table a","rows":1}]`, `[{"sql":"update a set b=1"}]`} {
		if _, err := checkBatch(make(bad), "s", now); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	signed := make(`[{"sql":"update a set b=1","rows":1}]`)
	signed.Statements = json.RawMessage(`[{"sql":"update a set b=2","rows":1}]`)
	if _, err := checkBatch(signed, "s", now); err == nil {
		t.Fatal("accepted a changed batch")
	}
}
