// adn-printer: waits on this computer for the app to send labels (already in the printer's own language) and hands
// them to the printer. Listens on localhost only; Tailscale Funnel gives it its address. Every request is signed.
// Settings in adn-printer.json beside the program; the first run asks which printer.
package main

import (
	"bufio"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

var (
	winspool     = syscall.NewLazyDLL("winspool.drv")
	enumPrinters = winspool.NewProc("EnumPrintersW")
	openPrinter  = winspool.NewProc("OpenPrinterW")
	closePrinter = winspool.NewProc("ClosePrinter")
	startDoc     = winspool.NewProc("StartDocPrinterW")
	endDoc       = winspool.NewProc("EndDocPrinter")
	writePrinter = winspool.NewProc("WritePrinter")
)

type printerInfo4 struct {
	name, server *uint16
	attributes   uint32
}

type docInfo1 struct{ name, output, datatype *uint16 }

func text(p *uint16) string {
	var u []uint16
	for ; p != nil && *p != 0; p = (*uint16)(unsafe.Add(unsafe.Pointer(p), 2)) {
		u = append(u, *p)
	}
	return syscall.UTF16ToString(u)
}

func printers() []string {
	const localAndConnected = 2 | 4
	var needed, count uint32
	enumPrinters.Call(localAndConnected, 0, 4, 0, 0, uintptr(unsafe.Pointer(&needed)), uintptr(unsafe.Pointer(&count)))
	if needed == 0 {
		return nil
	}
	buf := make([]byte, needed)
	ok, _, _ := enumPrinters.Call(localAndConnected, 0, 4, uintptr(unsafe.Pointer(&buf[0])), uintptr(needed), uintptr(unsafe.Pointer(&needed)), uintptr(unsafe.Pointer(&count)))
	if ok == 0 {
		return nil
	}
	var names []string
	for _, p := range unsafe.Slice((*printerInfo4)(unsafe.Pointer(&buf[0])), count) {
		names = append(names, text(p.name))
	}
	return names
}

func send(printer string, data []byte) error {
	name, _ := syscall.UTF16PtrFromString(printer)
	var h uintptr
	if ok, _, err := openPrinter.Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&h)), 0); ok == 0 {
		return fmt.Errorf("no se pudo abrir: %w", err)
	}
	defer closePrinter.Call(h)
	title, _ := syscall.UTF16PtrFromString("Etiquetas")
	raw, _ := syscall.UTF16PtrFromString("RAW")
	doc := docInfo1{name: title, datatype: raw}
	if ok, _, err := startDoc.Call(h, 1, uintptr(unsafe.Pointer(&doc))); ok == 0 {
		return fmt.Errorf("no se pudo empezar: %w", err)
	}
	defer endDoc.Call(h)
	var written uint32
	if ok, _, err := writePrinter.Call(h, uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), uintptr(unsafe.Pointer(&written))); ok == 0 || int(written) != len(data) {
		return fmt.Errorf("no se pudo enviar: %w", err)
	}
	return nil
}

type config struct {
	Key     string `json:"key"`
	Printer string `json:"printer"`
	Port    int    `json:"port"`
}

var printing sync.Mutex // one job at a time: two would mix their labels

func handler(c config) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"status":"ok"}`)
	})
	mux.HandleFunc("POST /print", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
		if err != nil || len(body) == 0 {
			http.Error(w, "bad body", http.StatusBadRequest)
			return
		}
		ts := r.Header.Get("x-print-ts")
		ms, _ := strconv.ParseInt(ts, 10, 64)
		mac := hmac.New(sha256.New, []byte(c.Key))
		mac.Write([]byte(ts + "\n"))
		mac.Write(body)
		sig, _ := hex.DecodeString(r.Header.Get("x-print-sig"))
		if !hmac.Equal(sig, mac.Sum(nil)) || time.Since(time.UnixMilli(ms)).Abs() > time.Minute {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		printing.Lock()
		defer printing.Unlock()
		if err := send(c.Printer, body); err != nil {
			log.Println("error:", err)
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		log.Printf("impreso: %d bytes", len(body))
		fmt.Fprint(w, `{"ok":true}`)
	})
	return mux
}

// The first run, by hand: she picks the printer and it is remembered.
func choose() string {
	names := printers()
	for i, n := range names {
		fmt.Printf("%d. %s\n", i+1, n)
	}
	in := bufio.NewReader(os.Stdin)
	for len(names) > 0 {
		fmt.Print("\nNumero de la impresora de etiquetas: ")
		line, err := in.ReadString('\n')
		if err != nil {
			break
		}
		if p, _ := strconv.Atoi(strings.TrimSpace(line)); p >= 1 && p <= len(names) {
			return names[p-1]
		}
	}
	return ""
}

func main() {
	exe, err := os.Executable()
	if err != nil {
		log.Fatal(err)
	}
	dir := filepath.Dir(exe)
	path := filepath.Join(dir, "adn-printer.json")
	var c config
	raw, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal([]byte(strings.TrimPrefix(string(raw), "\ufeff")), &c)
	}
	if err != nil || len(c.Key) < 20 {
		fmt.Println("Falta adn-printer.json (con la clave) al lado del programa:", err)
		time.Sleep(time.Minute)
		os.Exit(1)
	}
	if c.Port == 0 {
		c.Port = 8090
	}
	if c.Printer == "" {
		if c.Printer = choose(); c.Printer == "" {
			log.Fatal("no se eligio impresora")
		}
		out, _ := json.MarshalIndent(c, "", "  ")
		if err := os.WriteFile(path, out, 0o600); err != nil {
			log.Fatal(err)
		}
	}
	if f, err := os.OpenFile(filepath.Join(dir, "adn-printer.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
	}
	fmt.Printf("Listo. Impresora: %s. No cierres esta ventana (puerto %d).\n", c.Printer, c.Port)
	log.Printf("escuchando en 127.0.0.1:%d, impresora %q", c.Port, c.Printer)
	server := &http.Server{Addr: fmt.Sprintf("127.0.0.1:%d", c.Port), Handler: handler(c), ReadTimeout: 30 * time.Second}
	if err := server.ListenAndServe(); err != nil {
		fmt.Println(err)
		log.Fatal(err)
	}
}
