package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestVideoURLUsesCaracasClockAndEscapesPassword(t *testing.T) {
	c := Config{DVRHost: "192.168.101.5", DVRUser: "lector", DVRPassword: "p@ss:1"}
	start := time.Date(2026, 12, 17, 2, 0, 0, 0, time.UTC) // 22:00 the day before in Caracas
	got := videoURL(c, 4, start, start.Add(65*time.Minute))
	want := "http://lector:p%40ss%3A1@192.168.101.5/cgi-bin/loadfile.cgi?action=startLoad&channel=4&startTime=2026-12-16%2022:00:00&endTime=2026-12-16%2023:05:00"
	if got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
	if strings.Contains(got, "p@ss") {
		t.Fatal("password not escaped")
	}
}

func TestValidBell(t *testing.T) {
	now := time.Now()
	sign := func(key, ts string) string {
		m := hmac.New(sha256.New, []byte(key))
		m.Write([]byte(ts))
		return hex.EncodeToString(m.Sum(nil))
	}
	ts := strconv.FormatInt(now.UnixMilli(), 10)
	if !validBell("k", ts, sign("k", ts), now) {
		t.Fatal("a fresh, correctly signed ring must pass")
	}
	if validBell("k", ts, sign("other", ts), now) {
		t.Fatal("wrong key must fail")
	}
	old := strconv.FormatInt(now.Add(-2*time.Minute).UnixMilli(), 10)
	if validBell("k", old, sign("k", old), now) {
		t.Fatal("a stale ring must fail")
	}
	if validBell("k", "nope", "zz", now) {
		t.Fatal("garbage must fail")
	}
}
