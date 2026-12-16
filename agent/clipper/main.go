// clipper: runs on a branch's master machine. Asks the app which clips still need cutting, cuts each one
// from the DVR with ffmpeg, uploads it with the signed URL the app gave and reports back. The app decides
// what to cut; this program holds no Storage credentials.
//
// Two ways to run: with "listen" empty it does one pass and exits (manual tests, Task Scheduler); with
// "listen" set it stays up like adn-agent: the app rings POST /run (HMAC-signed, no parameters, so it can
// only make the clipper ask the app what is pending) and a pass also runs at start and every hour, so a
// missed ring or an outage never loses a clip.
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Config struct {
	AppURL      string `json:"app_url"`      // https://<the app>
	APIKey      string `json:"api_key"`      // CLIPS_API_KEY
	Branch      string `json:"branch"`       // la-fria | colon
	DVRHost     string `json:"dvr_host"`     // 192.168.101.5
	DVRUser     string `json:"dvr_user"`     // read-only user: playback + live only
	DVRPassword string `json:"dvr_password"` //
	FFmpeg      string `json:"ffmpeg"`       // optional full path; default "ffmpeg"
	MaxJobs     int    `json:"max_jobs"`     // optional: cut only this many per run (for tests); 0 = all
	Parallel    int    `json:"parallel"`     // optional: clips cut at the same time (the DVR limits sessions); default 2
	Listen      string `json:"listen"`       // optional, e.g. "127.0.0.1:8082": stay up and answer POST /run (localhost only; expose with Tailscale Funnel)
}

type Job struct {
	ID        string `json:"id"`
	Channel   int    `json:"channel"`
	Start     string `json:"start"`
	End       string `json:"end"`
	UploadURL string `json:"upload_url"`
}

// The DVR's clock is Caracas time (no DST).
var caracas = time.FixedZone("VET", -4*3600)

// The DVR's HTTP download hands recorded video over at network speed (a 2 min clip in ~1 s, against real time over RTSP).
func videoURL(c Config, channel int, start, end time.Time) string {
	t := func(x time.Time) string {
		return strings.ReplaceAll(x.In(caracas).Format("2006-01-02 15:04:05"), " ", "%20")
	}
	u := url.URL{Scheme: "http", User: url.UserPassword(c.DVRUser, c.DVRPassword), Host: c.DVRHost, Path: "/cgi-bin/loadfile.cgi"}
	u.RawQuery = fmt.Sprintf("action=startLoad&channel=%d&startTime=%s&endTime=%s", channel, t(start), t(end))
	return u.String()
}

func main() {
	exe, _ := os.Executable()
	cfgPath := filepath.Join(filepath.Dir(exe), "..", "clipper.json")
	if len(os.Args) > 1 {
		cfgPath = os.Args[1]
	}
	data, err := os.ReadFile(cfgPath)
	if err != nil {
		log.Fatalf("config %s: %v", cfgPath, err)
	}
	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil || cfg.AppURL == "" || cfg.APIKey == "" || cfg.Branch == "" || cfg.DVRHost == "" {
		log.Fatalf("config %s incomplete: %v", cfgPath, err)
	}
	if cfg.FFmpeg == "" {
		cfg.FFmpeg = "ffmpeg"
	}
	if cfg.Parallel < 1 {
		cfg.Parallel = 2
	}

	if cfg.Listen == "" {
		if err := runOnce(cfg); err != nil {
			log.Fatal(err)
		}
		return
	}

	wake := make(chan struct{}, 1) // rings that arrive during a pass collapse into one more pass
	ring := func() {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, `{"status":"ok"}`) })
	mux.HandleFunc("/run", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !validBell(cfg.APIKey, r.Header.Get("x-clips-ts"), r.Header.Get("x-clips-sig"), time.Now()) {
			http.Error(w, `{"success":false}`, http.StatusUnauthorized)
			return
		}
		ring()
		w.WriteHeader(http.StatusAccepted)
		fmt.Fprint(w, `{"success":true}`)
	})
	go func() { log.Fatal(http.ListenAndServe(cfg.Listen, mux)) }()
	log.Printf("listening on %s", cfg.Listen)

	tick := time.NewTicker(time.Hour)
	ring() // a pass at start
	for {
		select {
		case <-wake:
		case <-tick.C:
		}
		if err := runOnce(cfg); err != nil {
			log.Printf("pass failed: %v", err)
		}
	}
}

// The ring is the HMAC of its own timestamp with the shared clips key, valid for a minute. It carries
// nothing else: the worst a replay can do is one more "ask the app what is pending".
func validBell(key, ts, sig string, now time.Time) bool {
	n, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || now.Sub(time.UnixMilli(n)).Abs() > time.Minute {
		return false
	}
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(ts))
	got, err := hex.DecodeString(sig)
	return err == nil && hmac.Equal(got, mac.Sum(nil))
}

// One pass: ask the app what is pending and cut, upload and report each clip.
func runOnce(cfg Config) error {
	jobs, err := pending(cfg)
	if err != nil {
		return fmt.Errorf("asking the app: %w", err)
	}
	if cfg.MaxJobs > 0 && len(jobs) > cfg.MaxJobs {
		jobs = jobs[:cfg.MaxJobs]
	}
	log.Printf("%d clip(s) to cut", len(jobs))

	var wg sync.WaitGroup
	sem := make(chan struct{}, cfg.Parallel) // the DVR limits simultaneous sessions
	for _, j := range jobs {
		wg.Add(1)
		sem <- struct{}{}
		go func(j Job) {
			defer wg.Done()
			defer func() { <-sem }()
			size, err := handle(cfg, j)
			rep := map[string]any{"id": j.ID}
			if err != nil {
				log.Printf("%s failed: %v", j.ID, err)
				rep["error"] = err.Error()
			} else {
				log.Printf("%s done (%d MB)", j.ID, size>>20)
				rep["bytes"] = size
			}
			if err := report(cfg, rep); err != nil {
				log.Printf("%s: could not report: %v", j.ID, err)
			}
		}(j)
	}
	wg.Wait()
	return nil
}

func api(cfg Config, method, path string, body any) ([]byte, error) {
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, strings.TrimRight(cfg.AppURL, "/")+path, r)
	req.Header.Set("x-clips-key", cfg.APIKey)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("%s -> %d %s", path, res.StatusCode, out)
	}
	return out, nil
}

func pending(cfg Config) ([]Job, error) {
	out, err := api(cfg, "GET", "/api/clips/pending?branch="+url.QueryEscape(cfg.Branch), nil)
	if err != nil {
		return nil, err
	}
	var r struct{ Jobs []Job }
	return r.Jobs, json.Unmarshal(out, &r)
}

func report(cfg Config, rep map[string]any) error {
	_, err := api(cfg, "POST", "/api/clips/done", rep)
	return err
}

func handle(cfg Config, j Job) (int64, error) {
	start, err1 := time.Parse(time.RFC3339, j.Start)
	end, err2 := time.Parse(time.RFC3339, j.End)
	if err1 != nil || err2 != nil {
		return 0, fmt.Errorf("bad window")
	}
	tmp := filepath.Join(os.TempDir(), j.ID+".mp4")
	defer os.Remove(tmp)

	ctx, cancel := context.WithTimeout(context.Background(), end.Sub(start)+30*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, cfg.FFmpeg, "-nostdin", "-y", "-loglevel", "error", "-i", videoURL(cfg, j.Channel, start, end), "-map", "0:v:0", "-c:v", "copy", "-an", "-movflags", "+faststart", tmp)
	if out, err := cmd.CombinedOutput(); err != nil {
		// ffmpeg echoes the URL, which holds the password: never log it
		msg := strings.ReplaceAll(string(out), cfg.DVRPassword, "***")
		msg = strings.ReplaceAll(msg, url.QueryEscape(cfg.DVRPassword), "***")
		return 0, fmt.Errorf("ffmpeg: %v: %.200s", err, msg)
	}
	st, err := os.Stat(tmp)
	if err != nil || st.Size() < 100<<10 {
		return 0, fmt.Errorf("the DVR returned no video for that window")
	}

	f, err := os.Open(tmp)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	req, _ := http.NewRequestWithContext(ctx, "PUT", j.UploadURL, f)
	req.ContentLength = st.Size()
	req.Header.Set("Content-Type", "video/mp4")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("upload: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 200))
		return 0, fmt.Errorf("upload: %d %s", res.StatusCode, b)
	}
	return st.Size(), nil
}
