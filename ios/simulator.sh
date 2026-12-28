#!/bin/sh
# Startet die gebaute App zweimal im Simulator, prüft ihre Selbstauskunft (App/Probe.swift) und legt Bild und Protokoll ab.
#   ios/simulator.sh <Accanto.app> <Ausgabeordner>
set -eu
app=$1; out=$2; id=org.accanto.app; mkdir -p "$out"
phone=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
all = json.load(sys.stdin)["devices"]
runtimes = sorted((r for r in all if "SimRuntime.iOS" in r), key=lambda r: [int(n) for n in r.rsplit("iOS-", 1)[1].split("-")], reverse=True)
print(next(d["udid"] for r in runtimes for d in all[r] if d["name"].startswith("iPhone")))')
trap 'xcrun simctl shutdown "$phone" > /dev/null 2>&1 || true' EXIT
xcrun simctl bootstatus "$phone" -b
xcrun simctl uninstall "$phone" "$id" 2> /dev/null || true
xcrun simctl install "$phone" "$app"
xcrun simctl privacy "$phone" grant microphone "$id"
data=$(xcrun simctl get_app_container "$phone" "$id" data)
for run in 1 2; do # beim zweiten Mal muss die IndexedDB noch da sein
  n=0; rm -f "$data/Documents/probe.json"
  xcrun simctl launch --terminate-running-process --console-pty "$phone" "$id" --probe > "$out/lauf$run.txt" 2>&1 &
  until [ -s "$data/Documents/probe.json" ]; do
    n=$((n + 1)); [ "$n" -lt 300 ] || { echo "Die App meldet sich nicht." >&2; xcrun simctl io "$phone" screenshot "$out/fehler.png"; cat "$out/lauf$run.txt" >&2; [ ! -s "$data/Documents/probe.json" ] || { echo "Die Antwort kam erst jetzt:" >&2; cat "$data/Documents/probe.json" >&2; }; exit 1; } # die Rechner bei GitHub sind manchmal sehr langsam
    sleep 1
  done
  echo "Lauf $run: Antwort nach $n Runden"
  cp "$data/Documents/probe.json" "$out/probe$run.json"
  xcrun simctl io "$phone" screenshot "$out/bild$run.png"
  xcrun simctl terminate "$phone" "$id"
done
cat "$out/probe2.json"; echo
python3 - "$out/probe1.json" "$out/probe2.json" <<'P'
import json, sys
one, two = (json.load(open(f, encoding="utf-8")) for f in sys.argv[1:])
wrong = [k for k in ("sicher", "bruecke", "sperre", "subtle", "galerie", "mikrofon", "nimmtMp4", "text") if not two.get(k) or str(two[k]).startswith("FEHLT")]
if (one.get("starts"), two.get("starts")) != (1, 2): wrong.append("starts (IndexedDB überlebt den Neustart nicht)")
if two.get("fehler"): wrong.append("fehler")
sys.exit("Nicht in Ordnung: " + ", ".join(wrong) if wrong else 0)
P
