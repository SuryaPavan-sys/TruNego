"""Judge feedback (a): negotiate several issues at once, not only the price."""
from app import graph
from app.schemas import NegotiationConfig
from app.templates import template
from tests import signed_in_client

client = signed_in_client()
ISSUES = ["Quantity", "Delivery date", "Warranty", "Payment terms"]


def test_procurement_template_has_the_four_issues():
    t = template("procurement")
    assert t["terms"] == ISSUES and t["labels"]["seller"] == "Supplier"
    keys = [t["key"] for t in client.get("/api/meta").json()["templates"]]
    assert "procurement" in keys and keys[-1] == "custom"  # "Other" stays last in the dropdown


def test_room_from_procurement_template_offers_the_four_issues():
    r = client.post("/api/rooms", json={"role": "buyer", "template": "procurement", "item": "500 chairs"})
    assert r.status_code == 200
    v = client.get(f"/api/rooms/{r.json()['code']}", headers={"X-Player-Token": r.json()["token"]}).json()
    assert v["terms"] == ISSUES and v["price_label"] == "Order value"


def test_multi_issue_deal_reports_every_issue_term_by_term():
    s = graph.run_to_end(NegotiationConfig(
        provider="mock", template="procurement", terms=ISSUES, buyer_limit=900000, seller_limit=800000,
        buyer_brief={"terms": {"Quantity": {"want": "500", "priority": "must"},
                               "Delivery date": {"want": "15 Jan", "priority": "important"},
                               "Warranty": {"want": "3 years", "priority": "flexible"},
                               "Payment terms": {"want": "50% advance", "priority": "flexible"}}},
        seller_brief={"terms": {"Quantity": {"want": "500", "priority": "important"},
                                "Delivery date": {"want": "31 Jan", "priority": "flexible"},
                                "Warranty": {"want": "1 year", "priority": "important"},
                                "Payment terms": {"want": "100% advance", "priority": "must"}}},
    ).model_dump())
    assert s["status"] == "deal"
    assert set(s["final_terms"]) == set(ISSUES)  # every issue was agreed, not just the price
    review = s["report"]["terms_review"]
    assert review["buyer"]["Quantity"]["met"] == "yes"  # each side's must-have survived
    assert review["seller"]["Payment terms"]["met"] == "yes"
    assert all(set(review[side]) == set(ISSUES) for side in ("buyer", "seller"))
