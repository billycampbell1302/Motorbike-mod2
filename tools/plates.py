"""Read UK number plates from listing photos.

Usage: python tools/plates.py <photos.json> <plates.json>
photos.json: [{"id": "...", "urls": ["https://...jpg", ...]}]
plates.json: {"<id>": [{"reg": "AB12CDE", "confidence": 0.93, "n": 2, "photo": "https://..."}]}
Every plate in the photos is listed, best first: sellers often have another vehicle in shot, and
finder/analyse.js then picks the one whose age fits the bike.
"""
import datetime, json, re, sys, urllib.request
import numpy as np
import cv2
from fast_alpr import ALPR

UK = [
    re.compile(r"^[A-Z]{2}\d{2}[A-Z]{3}$"),       # AB12CDE (2001+)
    re.compile(r"^[A-HJ-NP-Y]\d{1,3}[A-Z]{3}$"),   # P123ABC (1983-2001)
    re.compile(r"^[A-Z]{3}\d{1,3}[A-HJ-NP-Y]$"),   # ABC123P (1963-1983)
]
# Common OCR mix-ups, fixed by position for the current format
TO_LETTER = {"0": "O", "1": "I", "2": "Z", "5": "S", "8": "B", "6": "G", "4": "A", "7": "T"}
TO_DIGIT = {"O": "0", "Q": "0", "D": "0", "I": "1", "L": "1", "Z": "2", "S": "5", "B": "8", "G": "6", "A": "4", "T": "7"}


def valid_age(t: str) -> bool:
    # current-style plates: age code 02 upwards (March) or 51 upwards (September), never in the future
    if UK[0].match(t):
        n, yy = int(t[2:4]), datetime.date.today().year % 100
        return 2 <= n <= yy or 51 <= n <= 50 + yy
    return True


def clean(text: str) -> str | None:
    t = re.sub(r"[^A-Z0-9]", "", (text or "").upper())
    if any(p.match(t) for p in UK) and valid_age(t):
        return t
    if len(t) == 7:  # try fixing the current format position by position: LLNNLLL
        fixed = "".join(
            (TO_LETTER.get(c, c) if i in (0, 1, 4, 5, 6) else TO_DIGIT.get(c, c)) for i, c in enumerate(t)
        )
        if UK[0].match(fixed) and valid_age(fixed):
            return fixed
    return None


def fetch(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 bike-finder"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = np.frombuffer(r.read(), np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


def read(alpr, img):
    """All the plates in one photo: {reg: confidence}"""
    found = {}
    # Bikes are often photographed at an angle and plates are small; also try an upscaled copy
    h, w = img.shape[:2]
    variants = [img]
    if max(h, w) < 1600:
        variants.append(cv2.resize(img, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC))
    for v in variants:
        for res in alpr.predict(v):
            if not res.ocr:
                continue
            reg = clean(res.ocr.text)
            conf = res.ocr.confidence
            conf = float(np.mean(conf)) if isinstance(conf, (list, tuple, np.ndarray)) else float(conf or 0)
            if reg and conf > found.get(reg, 0):
                found[reg] = conf
        if any(c > 0.85 for c in found.values()):
            break
    return found


def rank(seen, least=0.8):
    """seen: [(reg, confidence, photo)] -> best plates first (in the most photos, then the clearest)"""
    out = {}
    for reg, conf, url in seen:
        o = out.setdefault(reg, {"reg": reg, "confidence": 0, "n": 0, "photo": url})
        o["n"] += 1
        if conf > o["confidence"]:
            o["confidence"], o["photo"] = round(conf, 2), url
    return sorted((o for o in out.values() if o["confidence"] >= least), key=lambda o: (-o["n"], -o["confidence"]))


def main():
    src, dst = sys.argv[1], sys.argv[2]
    jobs = json.load(open(src))
    out = {}
    if not jobs:
        json.dump(out, open(dst, "w"))
        return
    alpr = ALPR(detector_model="yolo-v9-t-384-license-plate-end2end", ocr_model="cct-s-v2-global-model")
    for job in jobs:
        seen = []
        for url in job["urls"][:6]:
            try:
                img = fetch(url)
                if img is None:
                    continue
                seen += [(reg, conf, url) for reg, conf in read(alpr, img).items()]
            except Exception as e:  # one bad photo shouldn't stop the run
                print("photo failed", url, e, file=sys.stderr)
                continue
            if any(o["n"] >= 2 and o["confidence"] > 0.9 for o in rank(seen)):
                break  # the same plate read clearly in two photos
        plates = rank(seen)
        if plates:
            out[job["id"]] = plates[:4]
            print(job["id"], ", ".join(f'{p["reg"]} {p["confidence"]} x{p["n"]}' for p in plates[:4]))
    json.dump(out, open(dst, "w"), indent=1)


if __name__ == "__main__":
    main()
