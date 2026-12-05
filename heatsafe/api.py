"""Local JSON endpoint for the HeatSafe React demo."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from .forecast import get_forecast
from .heat_screening import SCREENING_LIMITS_C
from .planner import build_plan

DHAKA = {
    "label": "Dhaka, Bangladesh",
    "latitude_deg": 23.81,
    "longitude_deg": 90.41,
    "timeZone": "Asia/Dhaka",
}
VITE_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}
CHOICES = {
    "workload": ("heavy", "light", "moderate"),
    "acclimatisation": (*SCREENING_LIMITS_C, "mixed"),
    "selectedShift": ("baseline", "earlier"),
}
DEFAULTS = {"workload": "heavy", "acclimatisation": "mixed", "selectedShift": "baseline"}


class PlanHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        origin = self.headers.get("Origin")
        if origin in VITE_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        request = urlsplit(self.path)
        if request.path != "/api/plan":
            self._send_json(404, {"error": "Endpoint not found."})
            return

        query = parse_qs(request.query, keep_blank_values=True)
        if query.keys() - (CHOICES.keys() | {"dateLocal"}):
            self._send_json(400, {"error": "Unknown plan query parameter."})
            return
        if any(len(values) != 1 for values in query.values()):
            self._send_json(400, {"error": "Supply each query parameter once."})
            return

        settings = {**DEFAULTS, **{key: values[0] for key, values in query.items()}}
        for key, choices in CHOICES.items():
            if settings[key] not in choices:
                self._send_json(400, {"error": f"{key} must be one of: {', '.join(choices)}."})
                return

        try:
            forecast = get_forecast(DHAKA)
        except (URLError, OSError, RuntimeError, ValueError):
            self._send_json(502, {"error": "The live Dhaka forecast is unavailable."})
            return

        dates = {hour["timeLocal"][:10] for hour in forecast["hours"]}
        settings.setdefault("dateLocal", forecast["hours"][0]["timeLocal"][:10])
        if settings["dateLocal"] not in dates:
            self._send_json(400, {"error": "dateLocal must be a date in the live Dhaka forecast."})
            return

        settings["baselineShift"] = {"startLocal": "11:00", "endLocal": "16:00"}
        settings["earlierShift"] = {"startLocal": "06:00", "endLocal": "11:00"}
        self._send_json(200, build_plan(forecast, settings))


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8000), PlanHandler) as server:
        print("HeatSafe API listening on http://127.0.0.1:8000/api/plan", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
