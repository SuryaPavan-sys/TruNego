"""Use-case templates: the same negotiation engine for many kinds of deals.

A template only sets friendly names and suggested terms. Internally the paying side
is always "buyer" and the paid side is always "seller".
"""

TEMPLATES: dict[str, dict] = {
    "olx": {
        "label": "Buy / sell an item (OLX-style)",
        "labels": {"buyer": "Buyer", "seller": "Seller"},
        "price_label": "Price",
        "item": "Used MacBook Air M2 (2023)",
        "terms": ["Pickup or delivery", "Bill and warranty", "Accessories included"],
    },
    "rental": {
        "label": "Rent a house or flat",
        "labels": {"buyer": "Tenant", "seller": "Landlord"},
        "price_label": "Monthly rent",
        "item": "2BHK flat, Madhapur, Hyderabad",
        "terms": ["Security deposit", "Lease duration", "Move-in date", "Maintenance included"],
    },
    "creator": {
        "label": "Brand collaboration with a creator",
        "labels": {"buyer": "Brand", "seller": "Creator"},
        "price_label": "Collaboration fee",
        "item": "Instagram campaign for a skincare launch",
        "terms": ["Deliverables", "Usage rights", "Timeline", "Payment terms"],
    },
    "college": {
        "label": "College event sponsorship",
        "labels": {"buyer": "Sponsor company", "seller": "Student club"},
        "price_label": "Sponsorship amount",
        "item": "Title sponsorship for the college tech fest",
        "terms": ["Branding at the event", "Social media posts", "Stall at the event", "Payment schedule"],
    },
    "startup": {
        "label": "Startup service deal",
        "labels": {"buyer": "Client company", "seller": "Startup"},
        "price_label": "Contract value",
        "item": "Mobile app development project",
        "terms": ["Scope", "Timeline", "Payment terms", "Support period"],
    },
    "procurement": {
        "label": "Bulk supply order (multi-issue)",
        "labels": {"buyer": "Buyer", "seller": "Supplier"},
        "price_label": "Order value",
        "item": "500 office chairs for a new campus",
        "terms": ["Quantity", "Delivery date", "Warranty", "Payment terms"],
    },
    "custom": {
        "label": "Other business deal",
        "labels": {"buyer": "Paying side", "seller": "Receiving side"},
        "price_label": "Price",
        "item": "",
        "terms": [],
    },
}


def template(key: str) -> dict:
    return TEMPLATES.get(key) or TEMPLATES["custom"]
