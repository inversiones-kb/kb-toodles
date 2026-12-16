package main

import (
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
