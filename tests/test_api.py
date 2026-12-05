import io
import json
from pathlib import Path

from heatsafe import api


class InMemoryConnection:
    def __init__(self, request):
        self.request = request
        self.response = io.BytesIO()

    def makefile(self, mode, *args):
        assert mode == "rb"
        return io.BytesIO(self.request)

    def sendall(self, data):
        self.response.write(data)


def request_plan(path):
    request = f"GET {path} HTTP/1.0\r\nOrigin: http://localhost:5173\r\n\r\n"
    connection = InMemoryConnection(request.encode("ascii"))
    api.PlanHandler(connection, ("127.0.0.1", 0), None)
    headers, body = connection.response.getvalue().split(b"\r\n\r\n", 1)
    return headers.decode("ascii"), json.loads(body)


def test_endpoint_matches_fixture_shape_and_allows_vite(monkeypatch):
    fixture_path = Path(__file__).resolve().parents[1] / "data/heatsafe/dhaka-heavy-baseline.json"
    fixture = json.loads(fixture_path.read_text())
    forecast = {
        "location": api.DHAKA, "source": "live",
        "hours": [{"timeLocal": fixture["hours"][0]["timeLocal"]}],
    }
    monkeypatch.setattr(api, "get_forecast", lambda location: forecast)

    headers, plan = request_plan("/api/plan?workload=light&selectedShift=earlier")
    assert headers.startswith("HTTP/1.0 200 ")
    assert "Access-Control-Allow-Origin: http://localhost:5173" in headers

    assert plan.keys() == fixture.keys()
    assert plan["hours"][0].keys() == fixture["hours"][0].keys()
    assert plan["shifts"]["earlier"].keys() == fixture["shifts"]["earlier"].keys()
    assert plan["source"] == "live"
    assert plan["selectedShift"] == "earlier"
    assert plan["workload"] == "light"
    assert plan["acclimatisation"] == "mixed"
    assert plan["shifts"]["earlier"]["guidance"] is None


def test_endpoint_reports_bad_query_and_forecast_outage(monkeypatch):
    def unavailable(location):
        raise RuntimeError("Upstream failed")

    monkeypatch.setattr(api, "get_forecast", unavailable)
    for path, status in (("/api/plan?workload=invalid", 400), ("/api/plan", 502)):
        headers, body = request_plan(path)
        assert headers.startswith(f"HTTP/1.0 {status} ")
        assert body["error"]


def test_search_and_selected_city_plan(monkeypatch):
    berlin = {"label": "Berlin, Germany", "latitude_deg": 52.52,
              "longitude_deg": 13.41, "timeZone": "Europe/Berlin"}

    def search(query):
        assert query == "Berlin"
        return [{"locationId": 2950159, **berlin}]

    def lookup(location_id):
        assert location_id == 2950159
        return berlin

    def fetch(location):
        assert location == berlin
        return {"location": location, "source": "live", "hours": [{"timeLocal": "2026-12-05T00:00"}]}

    monkeypatch.setattr(api, "search_locations", search)
    monkeypatch.setattr(api, "get_location", lookup)
    monkeypatch.setattr(api, "get_forecast", fetch)
    headers, locations = request_plan("/api/locations?q=Berlin")
    assert headers.startswith("HTTP/1.0 200 ")
    assert locations == [{"locationId": 2950159, **berlin}]
    headers, plan = request_plan(f"/api/plan?locationId={locations[0]['locationId']}")
    assert headers.startswith("HTTP/1.0 200 ")
    assert plan["location"] == berlin
    assert plan["dateLocal"] == "2026-12-05"
    assert plan["shifts"]["baseline"]["guidance"] is None


def test_invalid_and_unknown_location_ids(monkeypatch):
    monkeypatch.setattr(api, "get_location", lambda location_id: None)
    for location_id, code in (("invalid", 400), ("123", 404)):
        headers, body = request_plan(f"/api/plan?locationId={location_id}")
        assert headers.startswith(f"HTTP/1.0 {code} ")
        assert body["error"]
