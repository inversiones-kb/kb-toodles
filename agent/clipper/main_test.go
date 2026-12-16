package main

import (
	"strings"
	"testing"
	"time"
)

func TestRtspURLUsesCaracasClockAndEscapesPassword(t *testing.T) {
	c := Config{DVRHost: "192.168.101.5", DVRUser: "lector", DVRPassword: "p@ss:1"}
	start := time.Date(2026, 12, 17, 2, 0, 0, 0, time.UTC) // 22:00 the day before in Caracas
	got := rtspURL(c, 4, start, start.Add(65*time.Minute))
	want := "rtsp://lector:p%40ss%3A1@192.168.101.5:554/cam/playback?channel=4&starttime=2026_12_16_22_00_00&endtime=2026_12_16_23_05_00"
	if got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
	if strings.Contains(got, "p@ss") {
		t.Fatal("password not escaped")
	}
}
