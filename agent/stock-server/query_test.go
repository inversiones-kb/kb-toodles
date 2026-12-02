package main

import (
	"testing"
	"time"
)

func TestCheckQuery(t *testing.T) {
	const secret = "s3cret"
	now := time.Unix(1_800_000_000, 0)
	params := []byte(`["2026-01-01","01"]`)
	mk := func(sqlText string, ts int64) queryRequest {
		return queryRequest{SQL: sqlText, Params: params, TS: ts, Sig: sign(secret, ts, sqlText, params)}
	}

	ok := mk("SELECT 1 WHERE a = ?", now.Unix())
	cases := []struct {
		name string
		req  queryRequest
		ok   bool
	}{
		{"valid select", ok, true},
		{"valid with", mk("WITH x AS (SELECT 1) SELECT * FROM x;", now.Unix()), true},
		{"stale", mk("SELECT 1", now.Unix()-3600), false},
		{"delete", mk("DELETE FROM t", now.Unix()), false},
		{"stacked", mk("SELECT 1; DROP TABLE t", now.Unix()), false},
		{"tampered sql", queryRequest{SQL: "SELECT 2", Params: params, TS: ok.TS, Sig: ok.Sig}, false},
		{"tampered params", queryRequest{SQL: ok.SQL, Params: []byte(`["x"]`), TS: ok.TS, Sig: ok.Sig}, false},
	}
	for _, c := range cases {
		if err := checkQuery(c.req, secret, now); (err == nil) != c.ok {
			t.Errorf("%s: ok=%v, err=%v", c.name, c.ok, err)
		}
	}
	if err := checkQuery(ok, "other", now); err == nil {
		t.Error("wrong secret accepted")
	}
}
