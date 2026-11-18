#!/usr/bin/env python3
"""Preview and copy selected personal 'Quỹ gia đình' rows to the family profile."""

import argparse
import collections
import datetime as dt
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request


DEFAULT_PROFILES = "/home/tinphan/workspace/private_finance/firefly-iii/import/profiles.json"
DEFAULT_TAXONOMY = "/home/tinphan/workspace/private_finance/WalletUIClone/category-taxonomy.json"
IMPORT_TAG = "Finwealth sync Quỹ gia đình"
SUBCATEGORY_TAG_PREFIX = "finwealth-subcategory:"
OBSERVATION_YEARS = {2025, 2026}
SPECIAL_TRANSFERS = {"quy sonic": "quỹ khuyến học"}


def normalize(value):
    value = (value or "").strip().casefold().replace("đ", "d")
    value = unicodedata.normalize("NFD", value)
    value = "".join(char for char in value if unicodedata.category(char) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


def tokens(value):
    ignored = {"cho", "cua", "voi", "tien", "mua", "phi", "gia", "dinh"}
    return {item for item in normalize(value).split() if len(item) > 1 and item not in ignored}


def integer_amount(value):
    return int(float(value or 0))


def external_id(source_profile_id, journal_id):
    return f"finwealth-family-sync-{source_profile_id}-{journal_id}"


class Firefly:
    def __init__(self, base_url, token):
        self.base_url = base_url.rstrip("/") + "/api/v1"
        self.token = token

    def request(self, method, path, payload=None, retries=3):
        url = path if path.startswith("http") else self.base_url + path
        body = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
        headers = {
            "Authorization": "Bearer " + self.token,
            "Accept": "application/vnd.api+json",
            "Content-Type": "application/json",
        }
        for attempt in range(retries):
            try:
                request = urllib.request.Request(url, data=body, headers=headers, method=method)
                with urllib.request.urlopen(request, timeout=90) as response:
                    raw = response.read()
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as error:
                detail = error.read().decode("utf-8", "replace")
                if error.code >= 500 and attempt + 1 < retries:
                    time.sleep(attempt + 1)
                    continue
                try:
                    message = json.loads(detail).get("message") or detail
                except json.JSONDecodeError:
                    message = detail
                raise RuntimeError(f"Firefly HTTP {error.code}: {message[:400]}") from error
            except urllib.error.URLError as error:
                if attempt + 1 < retries:
                    time.sleep(attempt + 1)
                    continue
                raise RuntimeError(f"Không kết nối được Firefly: {error}") from error

    def all(self, path):
        result = []
        url = self.base_url + path
        while url:
            page = self.request("GET", url)
            result.extend(page.get("data", []))
            url = page.get("links", {}).get("next")
        return result


def profiles(filename, source_id, target_name):
    with open(filename, encoding="utf-8") as handle:
        items = json.load(handle).get("profiles", [])
    source = next((item for item in items if item.get("id") == source_id), None)
    target = next(
        (item for item in items if item.get("name", "").strip().casefold() == target_name.strip().casefold()),
        None,
    )
    if not source or not target:
        raise RuntimeError("Không tìm thấy đúng hồ sơ nguồn hoặc hồ sơ Tài khoản Gia đình.")
    return source, target


def transaction_rows(groups):
    rows = []
    for group in groups:
        group_attrs = group.get("attributes", {})
        group_created_at = group_attrs.get("created_at")
        for transaction in group_attrs.get("transactions", []):
            rows.append({
                "group_id": group["id"],
                "created_at": transaction.get("created_at") or group_created_at,
                **transaction,
            })
    return rows


def load_taxonomy(filename):
    with open(filename, encoding="utf-8") as handle:
        data = json.load(handle)
    return {
        item["name"]: [child["name"] for child in item.get("children", [])]
        for item in data.get("categories", [])
    }


def transaction_subcategory(row):
    tag = next(
        (str(item) for item in row.get("tags", []) if str(item).startswith(SUBCATEGORY_TAG_PREFIX)),
        "",
    )
    if tag:
        return tag[len(SUBCATEGORY_TAG_PREFIX):].strip()
    match = re.search(r"(?:^|\n)Hạng mục con:\s*(.+?)(?:\n|$)", row.get("notes") or "")
    return match.group(1).strip() if match else ""


def asset_id(api, name):
    for account in api.all("/accounts?type=asset&limit=100"):
        if normalize(account.get("attributes", {}).get("name")) == normalize(name):
            return account["id"]
    raise RuntimeError(f"Không tìm thấy tài khoản tài sản {name!r}.")


KEYWORD_RULES = [
    ("Phụng dưỡng ba mẹ", r"\b(tay ninh|ba vinh|me anh|me thoa|ba the|ba me|bo me|ba me vo|cho ba|cho me)\b"),
    ("Lễ nghĩa", r"\b(dai ca nha|ca nha an|dam tang|vieng|vong hoa|tho cung|cung|sinh nhat|thoi noi|dam cuoi|cuoi|qua|tang|bieu)\b"),
    ("Phát triển bản thân", r"\b(team eco|dong nghiep|nhan vien|claude|chatgpt|openai|ai|hoc|khoa hoc|giao luu|quan he|sach)\b"),
    ("Con cái", r"\b(sonic|chich ngua sonic|tiem ngua sonic|sua em be|bim|hoc phi|do choi|sach vo)\b"),
    ("Sức khỏe", r"\b(thuoc|kham|vac ?xin|benh|nha khoa|cau long|the thao|gym|bao cao su)\b"),
    ("Đi lại", r"\b(xang|grab|taxi|gui xe|giu xe|cau duong|duong bo|bao hiem (oto|xe)|sua xe|xe may|oto|o to|vinfast|ac quy)\b"),
    ("Dịch vụ sinh hoạt", r"\b(dien thoai|internet|wifi|apple service|5g|tien dien|tien nuoc|truyen hinh)\b"),
    # Trang phục đứng trước nhóm ăn: "quan ao" không được khớp chữ "quan" (quán) của Ăn tiệm.
    ("Trang phục", r"\b(quan ao|giay dep|my pham|hot toc|cat toc)\b"),
    # Từ chắc chắn là ăn ngoài, xét trước Ăn ở nhà vì "ca phe"/"lau ca" chứa chữ "ca" (cá).
    ("Ăn tiệm", r"\b(cafe|ca phe|lau|dimsum|nha hang|buffet)\b"),
    ("Ăn ở nhà", r"\b(cho|sieu thi|trai cay|ca|cua|hai san|thuc an|mua do an)\b"),
    ("Ăn tiệm", r"\b(an|com|lau|dimsum|nha hang|quan|banh|bia|do uong|bun|pho|nuong|buffet|cafe|ca phe)\b"),
    ("Nhà cửa", r"\b(thue nha|sua nha|gia dung|do dac|noi that)\b"),
    ("Hưởng thụ", r"\b(du lich|di choi|khach san|xem phim|coi phim|resort|chup hinh)\b"),
    ("Ngân hàng", r"\b(lai suat|ngan hang|bank)\b"),
]


def training_rows(target_rows):
    result = []
    for row in target_rows:
        year = int(row["date"][:4])
        category = (row.get("category_name") or "").strip()
        if year in OBSERVATION_YEARS and category:
            result.append(row)
    return result


def infer_category(description, training):
    normalized = normalize(description)
    exact = collections.Counter(
        row["category_name"] for row in training if normalize(row.get("description")) == normalized
    )
    if exact:
        category, count = exact.most_common(1)[0]
        return category, "high", f"{count} mô tả trùng trong lịch sử 2025–2026"

    for category, pattern in KEYWORD_RULES:
        if re.search(pattern, normalized):
            return category, "medium", "quy tắc từ khóa theo diễn giải"

    query_tokens = tokens(description)
    scores = collections.defaultdict(float)
    evidence = collections.defaultdict(list)
    if query_tokens:
        for row in training:
            historical = tokens(row.get("description"))
            union = query_tokens | historical
            score = len(query_tokens & historical) / len(union) if union else 0
            if score >= 0.34:
                category = row["category_name"]
                scores[category] += score
                evidence[category].append(row.get("description") or "")
    if scores:
        ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
        category, score = ranked[0]
        confidence = "medium" if len(ranked) == 1 or score >= ranked[1][1] * 1.6 else "low"
        return category, confidence, f"gần với mô tả lịch sử: {evidence[category][0]}"
    return "Khác", "low", "không có mẫu lịch sử đủ gần"


SUBCATEGORY_RULES = {
    "Ăn tiệm": [
        ("Cafe", r"\b(cafe|ca phe)\b"),
    ],
    "Ăn ở nhà": [
        ("Đi chợ/siêu thị", r"\b(sieu thi|di cho|hai san|ca|cua|trai cay|thuc an|mua do an|mua do)\b"),
        ("Ăn tối", r"\b(an toi)\b"),
    ],
    "Đi lại": [
        ("Bảo hiểm xe", r"\b(bao hiem xe|bao hiem oto|bao hiem o to)\b"),
        ("Gửi xe", r"\b(gui xe|giu xe)\b"),
        ("Sửa chữa, bảo dưỡng xe", r"\b(sua xe|bao duong|thay vo|ac quy|pin xe|bien so|duong bo)\b"),
        ("Taxi/thuê xe", r"\b(taxi|grab|thue xe|di lai)\b"),
        ("Xăng xe", r"\b(xang|do xang)\b"),
    ],
    "Sức khỏe": [
        ("Thuốc men", r"\b(thuoc|kem danh rang|ban chai|bao cao su)\b"),
        ("Thể thao", r"\b(cau long|the thao|gym)\b"),
        ("Khám  chữa bệnh", r"\b(kham|benh|vac ?xin|nha khoa|vet thuong)\b"),
    ],
    "Con cái": [
        ("Học phí", r"\b(hoc phi)\b"),
        ("Sách vở", r"\b(sach|vo)\b"),
        ("Sữa", r"\b(sua|ta|bim)\b"),
    ],
    "Dịch vụ sinh hoạt": [
        ("Internet", r"\b(internet|wifi)\b"),
        ("Nước", r"\b(tien nuoc|nuoc sinh hoat)\b"),
        ("Truyền hình", r"\b(truyen hinh)\b"),
        ("Điện thoại cố định", r"\b(dien thoai co dinh)\b"),
        ("Điện thoại di động", r"\b(dien thoai|nap tien|5g)\b"),
        ("Điện", r"\b(tien dien(?! thoai)|dien sinh hoat)\b"),
    ],
    "Lễ nghĩa": [
        ("Weddings", r"\b(dam cuoi|cuoi)\b"),
        ("Thờ cúng", r"\b(cung|tho cung)\b"),
        ("Thăm hỏi", r"\b(tham hoi|tham benh)\b"),
        ("Biếu tặng", r"\b(bieu|tang|gui|cho|phung dieu|vieng|vong hoa)\b"),
        ("Big Family", r"\b(big family|dai ca nha|ca nha|sinh nhat|thoi noi)\b"),
    ],
    "Hưởng thụ": [
        ("Du lịch", r"\b(du lich|da lat|khach san|resort)\b"),
        ("Phim ảnh ca nhạc", r"\b(phim|ca nhac)\b"),
        ("Vui chơi giải trí", r"\b(vui choi|giai tri|di choi|chup hinh)\b"),
    ],
    "Nhà cửa": [
        ("Thuê nhà", r"\b(thue nha)\b"),
        ("Mua sắm đồ đạc", r"\b(mua|do dac|gia dung|noi that|tu|ban|ghe)\b"),
    ],
    "Phát triển bản thân": [
        ("Giao lưu, quan hệ", r"\b(giao luu|quan he|team eco|nhan vien|dong nghiep)\b"),
        ("Học hành", r"\b(hoc|khoa hoc|claude|chatgpt|openai|ai)\b"),
    ],
    "Trang phục": [
        ("Giầy dép", r"\b(giay|dep)\b"),
        ("Phụ kiện khác", r"\b(phu kien|cat toc|hot toc|ao mua)\b"),
        ("Quần áo", r"\b(quan ao|ao|quan)\b"),
    ],
    "Ngân hàng": [("Lãi suất", r"\b(lai suat|tien lai)\b")],
}


def infer_subcategory(description, category, training, taxonomy):
    allowed = taxonomy.get(category, [])
    if not allowed:
        return "", "not_applicable", "hạng mục cha không có cấp con trong dữ liệu Excel"
    normalized = normalize(description)
    exact = collections.Counter(
        transaction_subcategory(row)
        for row in training
        if row.get("category_name") == category
        and normalize(row.get("description")) == normalized
        and transaction_subcategory(row) in allowed
    )
    if exact:
        subcategory, count = exact.most_common(1)[0]
        return subcategory, "high", f"{count} mô tả trùng trong lịch sử 2025–2026"
    for subcategory, pattern in SUBCATEGORY_RULES.get(category, []):
        if subcategory in allowed and re.search(pattern, normalized):
            return subcategory, "medium", "quy tắc từ khóa trong đúng hạng mục cha"
    query_tokens = tokens(description)
    scores = collections.defaultdict(float)
    evidence = collections.defaultdict(list)
    if query_tokens:
        for row in training:
            if row.get("category_name") != category:
                continue
            subcategory = transaction_subcategory(row)
            if subcategory not in allowed:
                continue
            historical = tokens(row.get("description"))
            union = query_tokens | historical
            score = len(query_tokens & historical) / len(union) if union else 0
            if score >= 0.34:
                scores[subcategory] += score
                evidence[subcategory].append(row.get("description") or "")
    if scores:
        ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
        subcategory, score = ranked[0]
        confidence = "medium" if len(ranked) == 1 or score >= ranked[1][1] * 1.6 else "low"
        return subcategory, confidence, f"gần với mô tả lịch sử: {evidence[subcategory][0]}"
    return "", "low", "không có đủ căn cứ để chọn hạng mục con"


def source_expenses(api):
    return [
        row
        for row in transaction_rows(api.all("/transactions?limit=1000"))
        if row.get("type") == "withdrawal" and normalize(row.get("category_name")) == "quy gia dinh"
    ]


def target_cash_expenses(api, account_id):
    return [
        row
        for row in transaction_rows(api.all(f"/accounts/{account_id}/transactions?limit=1000"))
        if row.get("type") == "withdrawal" and str(row.get("source_id")) == str(account_id)
    ]


def target_cash_outflows(api, account_id):
    return [
        row
        for row in transaction_rows(api.all(f"/accounts/{account_id}/transactions?limit=1000"))
        if row.get("type") in {"withdrawal", "transfer"}
        and str(row.get("source_id")) == str(account_id)
    ]


def selection(args, rows):
    ids = set(args.journal_id or [])
    has_date_range = bool(args.from_date and args.to_date)
    has_created_range = bool(getattr(args, "from_created_date", None) and getattr(args, "to_created_date", None))
    if not ids and not has_date_range and not has_created_range:
        raise RuntimeError("Preview cần --journal-id hoặc khoảng ngày (--from-date/--to-date hoặc --from-created-date/--to-created-date); không tự chọn toàn bộ.")
    start = dt.date.fromisoformat(args.from_date) if args.from_date else None
    end = dt.date.fromisoformat(args.to_date) if args.to_date else None
    created_start = dt.date.fromisoformat(args.from_created_date) if getattr(args, "from_created_date", None) else None
    created_end = dt.date.fromisoformat(args.to_created_date) if getattr(args, "to_created_date", None) else None
    if start and end and start > end:
        raise RuntimeError("Khoảng ngày không hợp lệ.")
    if created_start and created_end and created_start > created_end:
        raise RuntimeError("Khoảng ngày tạo (created_at) không hợp lệ.")
    if start and ({start.year, end.year} - OBSERVATION_YEARS):
        raise RuntimeError("Skill hiện được giới hạn trong năm 2025–2026.")
    if created_start and ({created_start.year, created_end.year} - OBSERVATION_YEARS):
        raise RuntimeError("Skill hiện được giới hạn trong năm 2025–2026.")
    selected = []
    for row in rows:
        journal_id = str(row.get("transaction_journal_id"))
        date = dt.date.fromisoformat(row["date"][:10])
        created_raw = row.get("created_at")
        created_date = dt.date.fromisoformat(created_raw[:10]) if created_raw else None
        if ids and journal_id in ids:
            selected.append(row)
        elif start and end and start <= date <= end:
            selected.append(row)
        elif created_start and created_end and created_date and created_start <= created_date <= created_end:
            selected.append(row)
    missing = ids - {str(row.get("transaction_journal_id")) for row in selected}
    if missing:
        raise RuntimeError("Không tìm thấy journal nguồn hợp lệ: " + ", ".join(sorted(missing)))
    outside = [row for row in selected if int(row["date"][:4]) not in OBSERVATION_YEARS]
    if outside:
        raise RuntimeError("Skill hiện được giới hạn trong năm 2025–2026.")
    return sorted(selected, key=lambda row: (row["date"], int(row["transaction_journal_id"])))


def make_plan(args, source_api, target_api, taxonomy):
    cash_id = asset_id(target_api, args.target_account)
    sources = selection(args, source_expenses(source_api))
    target_rows = target_cash_outflows(target_api, cash_id)
    training = training_rows([row for row in target_rows if row.get("type") == "withdrawal"])
    imported = {row.get("external_id") for row in target_rows if row.get("external_id")}
    legacy = collections.Counter(
        (row["date"], integer_amount(row["amount"]), normalize(row.get("description")))
        for row in target_rows
    )
    candidates, skipped = [], []
    for row in sources:
        journal_id = str(row["transaction_journal_id"])
        identifier = external_id(args.source_profile_id, journal_id)
        exact_key = (row["date"], integer_amount(row["amount"]), normalize(row.get("description")))
        reason = None
        if identifier in imported:
            reason = "external_id đã tồn tại"
        elif legacy[exact_key]:
            legacy[exact_key] -= 1
            reason = "đã có cùng ngày giờ, số tiền và diễn giải"
        if reason:
            skipped.append({"source_journal_id": journal_id, "reason": reason})
            continue
        transfer_destination = SPECIAL_TRANSFERS.get(normalize(row.get("description")))
        if transfer_destination:
            category, confidence = "", "not_applicable"
            evidence = "quy ước chuyển khoản nội bộ theo lịch sử Quỹ sonic"
            subcategory, subcategory_confidence = "", "not_applicable"
            subcategory_evidence = "chuyển khoản nội bộ không dùng hạng mục"
            kind = "transfer"
        else:
            category, confidence, evidence = infer_category(row.get("description") or "", training)
            subcategory, subcategory_confidence, subcategory_evidence = infer_subcategory(
                row.get("description") or "", category, training, taxonomy
            )
            kind = "expense"
        candidates.append(
            {
                "kind": kind,
                "source_journal_id": journal_id,
                "date": row["date"],
                "amount": integer_amount(row["amount"]),
                "description": row.get("description") or "",
                "category": category,
                "confidence": confidence,
                "evidence": evidence,
                "subcategory": subcategory,
                "subcategory_confidence": subcategory_confidence,
                "subcategory_evidence": subcategory_evidence,
                "destination_account": transfer_destination or "",
                "external_id": identifier,
            }
        )
    return {
        "version": 3,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "source_profile_id": args.source_profile_id,
        "target_profile_name": args.target_profile_name,
        "target_account": args.target_account,
        "selection": {
            "from_date": args.from_date,
            "to_date": args.to_date,
            "from_created_date": getattr(args, "from_created_date", None),
            "to_created_date": getattr(args, "to_created_date", None),
            "journal_ids": args.journal_id or [],
        },
        "summary": {
            "selected": len(sources),
            "candidates": len(candidates),
            "skipped": len(skipped),
            "total_amount": sum(item["amount"] for item in candidates),
            "kinds": dict(collections.Counter(item["kind"] for item in candidates)),
            "transfer_total": sum(
                item["amount"] for item in candidates if item["kind"] == "transfer"
            ),
            "low_confidence": sum(item["confidence"] == "low" for item in candidates),
            "subcategory_low_confidence": sum(
                item["subcategory_confidence"] == "low" for item in candidates
            ),
            "categories": dict(
                collections.Counter(
                    item["category"] for item in candidates if item["kind"] == "expense"
                )
            ),
            "subcategories": {
                category: dict(
                    collections.Counter(
                        item["subcategory"] or "(để trống)"
                        for item in candidates
                        if item["kind"] == "expense" and item["category"] == category
                    )
                )
                for category in sorted(
                    {item["category"] for item in candidates if item["kind"] == "expense"}
                )
            },
        },
        "candidates": candidates,
        "skipped": skipped,
    }


def observe(source_api, target_api, target_account):
    cash_id = asset_id(target_api, target_account)
    source = [row for row in source_expenses(source_api) if int(row["date"][:4]) in OBSERVATION_YEARS]
    target = [row for row in target_cash_expenses(target_api, cash_id) if int(row["date"][:4]) in OBSERVATION_YEARS]
    labeled = training_rows(target)
    exact = collections.defaultdict(collections.Counter)
    for row in labeled:
        exact[normalize(row.get("description"))][row["category_name"]] += 1
    reusable = {description: counts.most_common(1)[0] for description, counts in exact.items() if description}
    result = {
        "years": [2025, 2026],
        "source_count": len(source),
        "source_by_year": dict(collections.Counter(row["date"][:4] for row in source)),
        "target_cash_boss_count": len(target),
        "target_by_year": dict(collections.Counter(row["date"][:4] for row in target)),
        "labeled_target_count": len(labeled),
        "target_categories": dict(collections.Counter(row["category_name"] for row in labeled)),
        "reusable_description_rules": len(reusable),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


def validate_plan(plan, source_rows, allowed_categories, taxonomy):
    source_by_id = {str(row.get("transaction_journal_id")): row for row in source_rows}
    allowed_confidence = {"high", "medium", "low", "reviewed", "not_applicable"}
    for item in plan.get("candidates", []):
        source = source_by_id.get(str(item.get("source_journal_id")))
        if not source:
            raise RuntimeError(f"Journal nguồn {item.get('source_journal_id')} không còn tồn tại.")
        if source["date"] != item.get("date") or integer_amount(source["amount"]) != item.get("amount") or (source.get("description") or "") != item.get("description"):
            raise RuntimeError(f"Journal {item['source_journal_id']} đã thay đổi; hãy tạo preview mới.")
        kind = item.get("kind", "expense")
        if kind not in {"expense", "transfer"}:
            raise RuntimeError(f"Loại bút toán không hợp lệ tại journal {item['source_journal_id']}.")
        if kind == "transfer":
            expected_destination = SPECIAL_TRANSFERS.get(normalize(item.get("description")))
            if not expected_destination or normalize(item.get("destination_account")) != normalize(expected_destination):
                raise RuntimeError(f"Đích chuyển khoản không hợp lệ tại journal {item['source_journal_id']}.")
            if item.get("category") or item.get("subcategory"):
                raise RuntimeError(f"Chuyển khoản journal {item['source_journal_id']} không được có hạng mục.")
            if item.get("confidence") != "not_applicable" or item.get("subcategory_confidence") != "not_applicable":
                raise RuntimeError(f"Confidence chuyển khoản không hợp lệ tại journal {item['source_journal_id']}.")
        else:
            if not (item.get("category") or "").strip():
                raise RuntimeError(f"Journal {item['source_journal_id']} chưa có hạng mục.")
            if item["category"] not in allowed_categories:
                raise RuntimeError(f"Hạng mục {item['category']!r} chưa có trong hồ sơ gia đình.")
        if item.get("confidence") not in allowed_confidence:
            raise RuntimeError(f"Confidence không hợp lệ tại journal {item['source_journal_id']}.")
        if item.get("confidence") == "low":
            raise RuntimeError(f"Journal {item['source_journal_id']} có độ tin cậy thấp và chưa được đánh dấu reviewed.")
        if kind == "transfer":
            if item.get("external_id") != external_id(plan["source_profile_id"], item["source_journal_id"]):
                raise RuntimeError(f"External ID không hợp lệ tại journal {item['source_journal_id']}.")
            continue
        subcategory = (item.get("subcategory") or "").strip()
        subcategory_confidence = item.get("subcategory_confidence")
        allowed_subcategories = taxonomy.get(item["category"], [])
        if subcategory and subcategory not in allowed_subcategories:
            raise RuntimeError(
                f"Hạng mục con {subcategory!r} không thuộc hạng mục cha {item['category']!r}."
            )
        if subcategory_confidence not in allowed_confidence | {"not_applicable"}:
            raise RuntimeError(f"Subcategory confidence không hợp lệ tại journal {item['source_journal_id']}.")
        if subcategory_confidence == "low":
            raise RuntimeError(
                f"Journal {item['source_journal_id']} có hạng mục con độ tin cậy thấp và chưa được reviewed."
            )
        if not allowed_subcategories and (subcategory or subcategory_confidence != "not_applicable"):
            raise RuntimeError(f"Journal {item['source_journal_id']} không được phép có hạng mục con.")
        if item.get("external_id") != external_id(plan["source_profile_id"], item["source_journal_id"]):
            raise RuntimeError(f"External ID không hợp lệ tại journal {item['source_journal_id']}.")


def execute(args, source_api, target_api, taxonomy):
    if not args.confirm:
        raise RuntimeError("Thiếu --confirm; chỉ thực thi sau khi người dùng đã xác nhận preview.")
    with open(args.plan, encoding="utf-8") as handle:
        plan = json.load(handle)
    if plan.get("source_profile_id") != args.source_profile_id or plan.get("target_profile_name", "").casefold() != args.target_profile_name.casefold():
        raise RuntimeError("Plan không thuộc đúng cặp hồ sơ hiện tại.")
    source_rows = source_expenses(source_api)
    cash_id = asset_id(target_api, plan["target_account"])
    target_rows = target_cash_outflows(target_api, cash_id)
    target_expenses = [row for row in target_rows if row.get("type") == "withdrawal"]
    allowed_categories = {row["category_name"] for row in training_rows(target_expenses)} | {"Khác"}
    validate_plan(plan, source_rows, allowed_categories, taxonomy)
    existing = {row.get("external_id") for row in target_rows if row.get("external_id")}
    created, skipped = 0, 0
    for item in plan.get("candidates", []):
        if item["external_id"] in existing:
            skipped += 1
            continue
        reference = hashlib.sha256(item["external_id"].encode()).hexdigest()[:32]
        kind = item.get("kind", "expense")
        tags = [IMPORT_TAG, f"wallet-ui:{kind}"]
        if kind == "expense" and item.get("subcategory"):
            tags.append(SUBCATEGORY_TAG_PREFIX + item["subcategory"])
        transaction = {
            "type": "transfer" if kind == "transfer" else "withdrawal",
            "date": item["date"],
            "amount": str(item["amount"]),
            "description": item["description"][:255],
            "currency_code": "VND",
            "source_id": cash_id,
            "notes": f"Đồng bộ từ tài khoản riêng, journal {item['source_journal_id']}",
            "tags": tags,
            "external_id": item["external_id"],
            "internal_reference": "family-sync-" + reference,
        }
        if kind == "transfer":
            transaction["destination_id"] = asset_id(target_api, item["destination_account"])
        else:
            transaction["destination_name"] = "Chi tiêu khác"
            transaction["category_name"] = item["category"][:255]
        payload = {"error_if_duplicate_hash": False, "apply_rules": False, "fire_webhooks": False, "transactions": [transaction]}
        target_api.request("POST", "/transactions", payload)
        existing.add(item["external_id"])
        created += 1
        if created % 25 == 0:
            print(f"Đã tạo {created} giao dịch...", flush=True)
    print(json.dumps({"created": created, "skipped_existing": skipped, "failed": 0}, ensure_ascii=False))


def validate_frozen_plan(args, source_api, target_api, taxonomy):
    with open(args.plan, encoding="utf-8") as handle:
        plan = json.load(handle)
    if plan.get("source_profile_id") != args.source_profile_id or plan.get("target_profile_name", "").casefold() != args.target_profile_name.casefold():
        raise RuntimeError("Plan không thuộc đúng cặp hồ sơ hiện tại.")
    source_rows = source_expenses(source_api)
    cash_id = asset_id(target_api, plan["target_account"])
    target_rows = target_cash_outflows(target_api, cash_id)
    target_expenses = [row for row in target_rows if row.get("type") == "withdrawal"]
    allowed_categories = {row["category_name"] for row in training_rows(target_expenses)} | {"Khác"}
    validate_plan(plan, source_rows, allowed_categories, taxonomy)
    print(
        json.dumps(
            {
                "valid": True,
                "candidates": len(plan.get("candidates", [])),
                "total_amount": sum(item["amount"] for item in plan.get("candidates", [])),
            },
            ensure_ascii=False,
        )
    )


def reconcile_special_transfers(args, source_api, target_api):
    if not args.confirm:
        raise RuntimeError("Thiếu --confirm; chỉ đối soát sau khi người dùng xác nhận.")
    journal_ids = [str(item) for item in (args.journal_id or [])]
    if not journal_ids:
        raise RuntimeError("Đối soát chuyển khoản cần ít nhất một --journal-id.")
    source_by_id = {
        str(row.get("transaction_journal_id")): row for row in source_expenses(source_api)
    }
    cash_id = asset_id(target_api, args.target_account)
    target_rows = target_cash_outflows(target_api, cash_id)
    target_by_external_id = collections.defaultdict(list)
    for row in target_rows:
        target_by_external_id[row.get("external_id")].append(row)
    updated, skipped = 0, 0
    for journal_id in journal_ids:
        source = source_by_id.get(journal_id)
        if not source:
            raise RuntimeError(f"Không tìm thấy journal nguồn Quỹ gia đình {journal_id}.")
        destination_name = SPECIAL_TRANSFERS.get(normalize(source.get("description")))
        if not destination_name:
            raise RuntimeError(f"Journal {journal_id} không khớp quy tắc chuyển khoản đặc biệt.")
        identifier = external_id(args.source_profile_id, journal_id)
        matches = target_by_external_id.get(identifier, [])
        if len(matches) != 1:
            raise RuntimeError(f"Journal {journal_id} cần đúng một giao dịch đích, tìm thấy {len(matches)}.")
        row = matches[0]
        destination_id = asset_id(target_api, destination_name)
        if row.get("type") == "transfer" and str(row.get("destination_id")) == str(destination_id):
            skipped += 1
            continue
        if row.get("type") != "withdrawal" or str(row.get("source_id")) != str(cash_id):
            raise RuntimeError(f"Giao dịch đích journal {journal_id} không còn là khoản chi cần chuyển đổi.")
        if (
            row.get("date") != source.get("date")
            or integer_amount(row.get("amount")) != integer_amount(source.get("amount"))
            or (row.get("description") or "") != (source.get("description") or "")
        ):
            raise RuntimeError(f"Giao dịch đích journal {journal_id} không còn khớp nguồn.")
        tags = [
            str(tag) for tag in row.get("tags", [])
            if not str(tag).startswith("wallet-ui:")
            and not str(tag).startswith(SUBCATEGORY_TAG_PREFIX)
        ]
        tags.extend([IMPORT_TAG, "wallet-ui:transfer"])
        transaction = {
            "transaction_journal_id": str(row["transaction_journal_id"]),
            "type": "transfer",
            "date": row["date"],
            "amount": row["amount"],
            "description": row["description"],
            "currency_id": row["currency_id"],
            "source_id": cash_id,
            "destination_id": destination_id,
            "category_id": None,
            "notes": row.get("notes"),
            "tags": list(dict.fromkeys(tags)),
            "external_id": row.get("external_id"),
            "internal_reference": row.get("internal_reference"),
        }
        payload = {
            "apply_rules": False,
            "fire_webhooks": False,
            "transactions": [transaction],
        }
        result = target_api.request("PUT", f"/transactions/{row['group_id']}", payload)
        result_rows = transaction_rows([result["data"]])
        verified = next(
            (item for item in result_rows if item.get("external_id") == identifier), None
        )
        if not verified or verified.get("type") != "transfer" or str(verified.get("destination_id")) != str(destination_id):
            raise RuntimeError(f"Firefly chưa xác nhận chuyển đổi journal {journal_id}.")
        updated += 1
    print(json.dumps({"updated": updated, "skipped_existing": skipped, "failed": 0}, ensure_ascii=False))


def build_parser():
    result = argparse.ArgumentParser()
    result.add_argument(
        "command",
        choices=("observe", "preview", "validate", "execute", "reconcile-transfers"),
    )
    result.add_argument("--profiles", default=DEFAULT_PROFILES)
    result.add_argument("--taxonomy", default=DEFAULT_TAXONOMY)
    result.add_argument("--base-url", default=os.environ.get("FIREFLY_BASE_URL", "http://127.0.0.1"))
    result.add_argument("--source-profile-id", default="primary")
    result.add_argument("--target-profile-name", default="Tài khoản Gia đình")
    result.add_argument("--target-account", default="cash boss")
    result.add_argument("--from-date")
    result.add_argument("--to-date")
    result.add_argument("--from-created-date")
    result.add_argument("--to-created-date")
    result.add_argument("--journal-id", action="append")
    result.add_argument("--output")
    result.add_argument("--plan")
    result.add_argument("--confirm", action="store_true")
    return result


def main():
    args = build_parser().parse_args()
    source_profile, target_profile = profiles(args.profiles, args.source_profile_id, args.target_profile_name)
    source_api = Firefly(args.base_url, source_profile["token"])
    target_api = Firefly(args.base_url, target_profile["token"])
    taxonomy = load_taxonomy(args.taxonomy)
    if args.command == "observe":
        observe(source_api, target_api, args.target_account)
        return
    if args.command == "preview":
        if not args.output:
            raise RuntimeError("Preview cần --output để lưu frozen plan.")
        plan = make_plan(args, source_api, target_api, taxonomy)
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        with open(args.output, "w", encoding="utf-8") as handle:
            json.dump(plan, handle, ensure_ascii=False, indent=2)
        os.chmod(args.output, 0o600)
        print(json.dumps(plan["summary"], ensure_ascii=False, indent=2))
        print(f"PLAN_SAVED: {args.output}")
        return
    if args.command == "reconcile-transfers":
        reconcile_special_transfers(args, source_api, target_api)
        return
    if not args.plan:
        raise RuntimeError("Validate/execute cần --plan.")
    if args.command == "validate":
        validate_frozen_plan(args, source_api, target_api, taxonomy)
        return
    execute(args, source_api, target_api, taxonomy)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"SYNC_FAILED: {error}", file=sys.stderr)
        sys.exit(1)
