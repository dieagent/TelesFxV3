
import json, re, sys
from html.parser import HTMLParser

PATH = "/workspace/telesfx-copy/messages.en.json"
doc = json.load(open(PATH))
print("JSON parses: OK")
msgs = doc["messages"]

ALLOWED = {"b","strong","i","em","u","ins","s","strike","del","span","tg-spoiler","a","tg-emoji","tg-time","code","pre","blockquote"}
VOID = set()
NAMED = {"lt","gt","amp","quot"}
BLOCK_TYPES = {"paragraph","heading","pre","footer","divider","mathematical_expression","anchor","list","blockquote","expandable_blockquote","pullquote","collage","slideshow","table","details","map","buttons","animation","audio","document","photo","video","voice_note","thinking"}
BLOCK_FIELDS = {
 "paragraph": {"type","text"}, "heading": {"type","text","size"}, "pre": {"type","text","language"},
 "footer": {"type","text"}, "divider": {"type"}, "list": {"type","items"},
 "blockquote": {"type","blocks","credit"}, "expandable_blockquote": {"type","blocks","credit"},
 "table": {"type","cells","is_bordered","is_striped","is_compact","caption"},
 "details": {"type","summary","blocks","is_open"}, "buttons": {"type","buttons","align"},
}
RICH_TEXT_TYPES = {"bold","italic","underline","strikethrough","spoiler","code","url","marked","subscript","superscript"}

errors, warnings = [], []

class Checker(HTMLParser):
    def __init__(self, key):
        super().__init__(convert_charrefs=False)
        self.key = key; self.stack = []; self.text_len = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag not in ALLOWED:
            errors.append(f"{self.key}: disallowed tag <{tag}>"); return
        if tag == "span" and a.get("class") != "tg-spoiler":
            errors.append(f"{self.key}: <span> without class tg-spoiler")
        if tag == "a" and not a.get("href"):
            errors.append(f"{self.key}: <a> without href")
        if tag == "blockquote" and set(a) - {"expandable"}:
            errors.append(f"{self.key}: unexpected blockquote attrs {a}")
        if tag in ("b","i","u","s","code","pre","tg-spoiler","em","strong") and attrs:
            errors.append(f"{self.key}: unexpected attrs on <{tag}>")
        # nesting rules: code/pre cannot contain other entities except pre>code
        if self.stack and self.stack[-1] in ("code",) :
            errors.append(f"{self.key}: <{tag}> nested inside <code>")
        if self.stack and self.stack[-1] == "pre" and tag != "code":
            errors.append(f"{self.key}: <{tag}> nested inside <pre>")
        if tag == "a" and "a" in self.stack:
            errors.append(f"{self.key}: nested <a>")
        self.stack.append(tag)
    def handle_startendtag(self, tag, attrs):
        errors.append(f"{self.key}: self-closing <{tag}/> not allowed in HTML parse mode")
    def handle_endtag(self, tag):
        if not self.stack:
            errors.append(f"{self.key}: stray </{tag}>"); return
        top = self.stack.pop()
        if top != tag:
            errors.append(f"{self.key}: mismatched </{tag}>, expected </{top}>")
    def handle_data(self, d):
        self.text_len += len(d)
        if "<" in d or ">" in d:
            errors.append(f"{self.key}: raw < or > in text: {d[:40]!r}")
    def handle_entityref(self, name):
        self.text_len += 1
        if name not in NAMED:
            errors.append(f"{self.key}: unsupported entity &{name};")
    def handle_charref(self, name):
        self.text_len += 1
    def close(self):
        super().close()
        if self.stack:
            errors.append(f"{self.key}: unclosed tags {self.stack}")

def utf16len(s): return len(s.encode("utf-16-le")) // 2

stats = {"max_text": (0,""), "max_caption": (0,""), "max_cb": (0,""), "buttons": 0, "max_label": (0,"")}
PLAIN = {"payment.invoice_title","payment.invoice_description","payment.invoice_label","rate.button_spam","payment.precheckout_failed"}

def check_rich_text(key, t):
    if isinstance(t, str): return len(t)
    if isinstance(t, list): return sum(check_rich_text(key, x) for x in t)
    if isinstance(t, dict):
        if t.get("type") not in RICH_TEXT_TYPES:
            errors.append(f"{key}: rich text type {t.get('type')} not allowed")
        if set(t) - {"type","text","url"}: errors.append(f"{key}: rich text extra fields {set(t)}")
        if t.get("type") == "url" and "url" not in t: errors.append(f"{key}: url rich text missing url")
        return check_rich_text(key, t.get("text",""))
    errors.append(f"{key}: bad rich text {t!r}"); return 0

def check_blocks(key, blocks, counter):
    if not isinstance(blocks, list): errors.append(f"{key}: blocks not a list"); return 0
    total = 0
    for bl in blocks:
        counter[0] += 1
        t = bl.get("type")
        if t not in BLOCK_TYPES: errors.append(f"{key}: unknown block type {t}"); continue
        extra = set(bl) - BLOCK_FIELDS.get(t, set(bl))
        if extra: errors.append(f"{key}: block {t} has undocumented fields {extra}")
        if t in ("paragraph","heading","pre","footer"): total += check_rich_text(key, bl["text"])
        if t == "heading" and not (1 <= bl["size"] <= 6): errors.append(f"{key}: heading size out of range")
        if t in ("blockquote","expandable_blockquote"):
            total += check_blocks(key, bl["blocks"], counter)
            if "credit" in bl: total += check_rich_text(key, bl["credit"])
        if t == "details":
            total += check_rich_text(key, bl["summary"]); total += check_blocks(key, bl["blocks"], counter)
        if t == "list":
            for it in bl["items"]:
                counter[0] += 1
                if set(it) - {"blocks","has_checkbox","is_checked","value","type"}: errors.append(f"{key}: list item extra fields")
                total += check_blocks(key, it["blocks"], counter)
        if t == "table":
            for row in bl["cells"]:
                counter[0] += 1
                if len(row) > 20: errors.append(f"{key}: table has >20 columns")
                for c in row:
                    if set(c) - {"text","is_header","colspan","rowspan","align","valign"}: errors.append(f"{key}: cell extra fields {set(c)}")
                    if c.get("align") not in ("left","center","right") or c.get("valign") not in ("top","middle","bottom"): errors.append(f"{key}: bad cell align")
                    if "text" in c: total += check_rich_text(key, c["text"])
            if "caption" in bl: total += check_rich_text(key, bl["caption"])
        if t == "buttons":
            if not 1 <= len(bl["buttons"]) <= 8: errors.append(f"{key}: button row size")
            for bt in bl["buttons"]:
                check_button(key, bt, rich=True)
    return total

def check_button(key, bt, rich=False):
    stats["buttons"] += 1
    label = bt["text"]
    if isinstance(label, str) and len(label) > stats["max_label"][0]: stats["max_label"] = (len(label), key + " / " + label)
    kinds = [k for k in ("callback_data","url","copy_text") if k in bt]
    if len(kinds) != 1: errors.append(f"{key}: button {label!r} must have exactly one action")
    if "callback_data" in bt:
        n = len(bt["callback_data"].encode())
        if n > 64 or n < 1: errors.append(f"{key}: callback_data {bt['callback_data']!r} is {n} bytes")
        if n > stats["max_cb"][0]: stats["max_cb"] = (n, bt["callback_data"])
        if "{" in bt["callback_data"]:
            # worst case estimate: assume each placeholder expands to a 12-digit id
            est = len(re.sub(r"\{[a-z0-9_]+\}", "0"*12, bt["callback_data"]).encode())
            if est > 64: errors.append(f"{key}: callback_data may exceed 64 bytes when filled ({est})")
    if "url" in bt and not re.match(r"^(https://|tg://|\{[a-z0-9_]+\}$)", bt["url"]):
        errors.append(f"{key}: bad url {bt['url']}")
    if rich:
        if set(bt) - {"text","style","url","callback_data"}: errors.append(f"{key}: rich button extra fields")

BANNED = [r"guarantee[ds]? (a )?profit", r"guaranteed returns?", r"risk[- ]free", r"sure[- ]shot", r"100 ?% (win|profit|accurate)", r"no[- ]loss", r"can'?t lose", r"sure profit", r"profit guaranteed"]
NEG = re.compile(r"(never|not|no|don't|nothing) [^.]*$", re.I)

keys = set()
for m in msgs:
    k = m["key"]
    if k in keys: errors.append(f"duplicate key {k}")
    keys.add(k)
    for f in ("key","section","type","parse_mode","body","buttons","placeholders","notes"):
        if f not in m: errors.append(f"{k}: missing field {f}")
    if m["type"] not in ("text","caption","rich"): errors.append(f"{k}: bad type")
    body = m["body"]
    if k in PLAIN:
        if re.search(r"<[^>]+>", body): errors.append(f"{k}: plain field contains tags")
        vis = len(body)
    else:
        if m["parse_mode"] != "HTML": errors.append(f"{k}: parse_mode should be HTML")
        c = Checker(k); c.feed(body); c.close()
        vis = c.text_len
    limit = 1024 if m["type"] == "caption" else 4096
    if k in ("payment.invoice_title",): limit = 32
    if k == "payment.invoice_description": limit = 255
    if k == "rate.button_spam": limit = 200
    if vis > limit: errors.append(f"{k}: length {vis} > {limit}")
    if m["type"] == "caption":
        if vis > stats["max_caption"][0]: stats["max_caption"] = (vis, k)
    elif k not in PLAIN:
        if vis > stats["max_text"][0]: stats["max_text"] = (vis, k)
    for row in m["buttons"]:
        if not isinstance(row, list) or not row: errors.append(f"{k}: bad button row")
        for bt in row: check_button(k, bt)
    if "rich" in m:
        cnt = [0]
        tot = check_blocks(k, m["rich"]["rich_message"]["blocks"], cnt)
        if tot > 32768: errors.append(f"{k}: rich text too long")
        if cnt[0] > 500: errors.append(f"{k}: too many blocks")
    # placeholders declared == used
    used = set()
    def walk(x):
        if isinstance(x,str): used.update(re.findall(r"\{([a-z0-9_]+)\}", x))
        elif isinstance(x,dict): [walk(v) for v in x.values()]
        elif isinstance(x,list): [walk(v) for v in x]
    walk([body, m["buttons"], m.get("rich")])
    if sorted(used) != m["placeholders"]: errors.append(f"{k}: placeholder list mismatch")
    # banned language
    allt = json.dumps([body, m.get("rich")], ensure_ascii=False).lower()
    for pat in BANNED:
        for mm in re.finditer(pat, allt):
            ctx = allt[max(0, mm.start()-40):mm.start()]
            if not NEG.search(ctx): errors.append(f"{k}: banned phrase '{mm.group()}'")
    # stray braces
    if re.search(r"\{[^}]*[^a-z0-9_}][^}]*\}", body): warnings.append(f"{k}: odd braces")

print("messages:", len(msgs))
print("buttons checked:", stats["buttons"])
print("longest text:", stats["max_text"])
print("longest caption:", stats["max_caption"])
print("longest callback_data:", stats["max_cb"])
print("longest button label:", stats["max_label"])
print("rich alternatives:", sum(1 for m in msgs if "rich" in m))
print("warnings:", warnings)
print("errors:", len(errors))
for e in errors: print("  -", e)
sys.exit(1 if errors else 0)
