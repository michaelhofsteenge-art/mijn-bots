#!/usr/bin/env python3
"""Optioneel AI-voorstel. Zonder sleutel doet de API zelf een trefwoordvoorstel."""
import json
import os
import urllib.request

CATEGORIES = "recepten, klimaat, politiek, israel-gaza, immigratie, humor, mindtricks, goocheltrucs, gezondheid, beleggen, ai-tech, spiritualiteit, zelfontwikkeling, reizen, oekraine, wetenschap, overig"


def _post(url, key, payload, timeout):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Authorization", "Bearer " + key)
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def _parse(content):
    text = (content or "").strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1]
        if text.endswith("```"):
            text = text[: text.rfind("```")]
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("geen JSON")
    return json.loads(text[start : end + 1])


def suggest(bundle):
    """Geeft een dict met suggestion/summary/recipe/claims, of None als AI uit staat.
    Bij een fout een dict met alleen 'warning'."""
    key = os.environ.get("KNIPSELMAP_AI_KEY", "").strip()
    if not key:
        return None
    base = os.environ.get("KNIPSELMAP_AI_BASE", "https://api.x.ai/v1").rstrip("/")
    model = os.environ.get("KNIPSELMAP_AI_MODEL", "grok-3").strip() or "grok-3"
    body = (bundle or "")[:12000]
    prompt = (
        "Je ordent een privé-knipsel voor Mike. Antwoord alleen met JSON, zonder markdown.\n"
        "Schrijf reason, summary, tags, claims en receptteksten ALTIJD in het Nederlands, "
        "ook als het knipsel Engels of een andere taal is. Vertaal beweringen. "
        "Laat namen, cijfers en URL's onvertaald.\n"
        "Sleutels: category (een van: " + CATEGORIES + "), confidence (0 tot 1), "
        "reason (korte Nederlandse zin), summary (max 400 tekens, Nederlands), "
        "tags (lijst van max 5 korte Nederlandse woorden), "
        "recipe (null, of {title, servings, ingredients: [], steps: []} — alleen bij een echt recept, teksten in het Nederlands), "
        "claims (lijst van controleerbare beweringen in het Nederlands, leeg bij humor, recepten en mind tricks).\n\n"
        "Knipsel:\n" + body
    )
    try:
        data = _post(base + "/chat/completions", key, {
            "model": model,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": "Je antwoordt uitsluitend in het Nederlands, met één JSON-object."},
                {"role": "user", "content": prompt},
            ],
        }, 45)
        content = data["choices"][0]["message"]["content"]
        parsed = _parse(content)
        cat = str(parsed.get("category") or "")
        if cat not in CATEGORIES.split(", "):
            cat = ""
        suggestion = None
        if cat:
            try:
                conf = float(parsed.get("confidence") or 0.5)
            except (TypeError, ValueError):
                conf = 0.5
            suggestion = {"id": cat, "confidence": max(0, min(1, conf)), "reason": str(parsed.get("reason") or "")[:300]}
        recipe = parsed.get("recipe")
        if not isinstance(recipe, dict):
            recipe = None
        claims = parsed.get("claims") if isinstance(parsed.get("claims"), list) else []
        tags = parsed.get("tags") if isinstance(parsed.get("tags"), list) else []
        return {
            "suggestion": suggestion,
            "summary": str(parsed.get("summary") or "")[:2000],
            "recipe": recipe,
            "claims": [str(c)[:500] for c in claims][:20],
            "tags": [str(t)[:40] for t in tags][:8],
        }
    except Exception as exc:
        return {"warning": "AI-voorstel mislukt (" + type(exc).__name__ + "). Het trefwoordvoorstel wordt gebruikt."}
