"""Tests for the label / tag print profiles (app/label_profiles.py) and the
profile-driven TSPL builder in the stock router."""
import asyncio

import pytest

from app import database as app_database
from app import label_profiles
from app.routers import stock


SAMPLE_ITEM = {
    "tag_number": 14001,
    "item_name": "RING",
    "purity": "22K",
    "touch": "916",
    "metal": "gold",
    "gross_weight_grams": 2.329,
    "net_weight_grams": 2.204,
    "huid": "DKDIW9",
    "size": "20",
    "addons": [],
}

EXPECTED_HEADER = (
    "SIZE 103.0 mm,36.0 mm\n"
    "GAP 0.18 inch,0 inch\n"
    "DIRECTION 1\n"
    "REFERENCE 0,0\n"
    "DENSITY 12\n"
    "SPEED 3\n"
    "CLS\n"
    'RFID WRITE,0,H,0,12,EPC,"4E4A00014001"\n'
)


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = docs or []

    async def find_one(self, query, *args, **kwargs):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                return doc
        return None

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                doc.update(update.get("$set", {}))
                return
        if upsert:
            new_doc = dict(query)
            new_doc.update(update.get("$set", {}))
            self.docs.append(new_doc)


class _FakeDB:
    def __init__(self):
        self.settings = _FakeCollection([])


@pytest.fixture()
def fake_db(monkeypatch):
    fake = _FakeDB()
    monkeypatch.setattr(app_database, "db", fake)
    return fake


# --------------------------------------------------------------------------- #
# File profiles
# --------------------------------------------------------------------------- #
def test_profiles_load_from_files():
    files = label_profiles.reload_file_profiles()
    assert "srk_tags" in files
    assert "tagway" in files
    assert files["srk_tags"]["verified"] is True
    assert files["tagway"]["verified"] is False  # clone is untuned on purpose
    assert files["tagway"]["tag"]["protocol"] == "ISO/IEC 18000-6C, EPCglobal Class 1 Gen 2"
    assert files["tagway"]["tag"]["epc_memory_bits"] == 96


def test_default_profile_reproduces_shop_confirmed_tspl():
    tspl, epc = stock.build_rfid_tspl(SAMPLE_ITEM)
    assert epc == "4E4A00014001"
    assert tspl.startswith(EXPECTED_HEADER)
    assert tspl.endswith("PRINT 1,1\n")
    # Front detail line + back barcode still land where the shop tuned them.
    assert 'TEXT 46,35,"3",0,1,1,"RING"' in tspl
    assert 'BARCODE 46,236,"128",34,0,0,2,2,"14001"' in tspl


def test_profile_size_flows_into_printed_label():
    profile = label_profiles.get_file_profile_sync("srk_tags")
    profile["tspl"]["size_mm"] = [80.0, 26.0]
    profile["tspl"]["gap_inch"] = [0.1, 0.0]
    tspl, _ = stock.build_rfid_tspl(SAMPLE_ITEM, profile=profile)
    assert tspl.startswith("SIZE 80.0 mm,26.0 mm\n")
    assert "GAP 0.1 inch,0 inch\n" in tspl


def test_epc_encoding_matches_legacy_rule():
    profile = label_profiles.get_file_profile_sync("srk_tags")
    assert label_profiles.tag_number_to_epc(14000, profile) == "4E4A00014000"
    assert label_profiles.tag_number_to_epc(13999, profile) == format(13999, "012X")
    with pytest.raises(ValueError):
        label_profiles.tag_number_to_epc(100_000_000, profile)


def test_encode_rfid_false_drops_write_command():
    tspl, _ = stock.build_rfid_tspl(SAMPLE_ITEM, encode_rfid=False)
    assert "RFID WRITE" not in tspl


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
def test_validate_profile_update_rejects_bad_values():
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tspl": {"size_mm": [1, 2]}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tspl": {"direction": 5}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tspl": {"density": 99}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"epc_encoding": {"prefix_hex": "ZZ"}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({})


def test_validate_profile_update_normalises():
    clean = label_profiles.validate_profile_update(
        {"tspl": {"size_mm": [50, 25], "speed": 4}, "epc_encoding": {"prefix_hex": "4e4a"}}
    )
    assert clean["tspl"] == {"size_mm": [50.0, 25.0], "speed": 4}
    assert clean["epc_encoding"]["prefix_hex"] == "4E4A"


# --------------------------------------------------------------------------- #
# DB-backed overrides + active selection
# --------------------------------------------------------------------------- #
def test_active_profile_defaults_to_srk(fake_db):
    assert asyncio.run(label_profiles.get_active_profile_name()) == "srk_tags"


def test_override_roundtrip_and_reset(fake_db):
    async def scenario():
        await label_profiles.save_profile_override("tagway", {"tspl": {"size_mm": [60.0, 30.0]}})
        merged = await label_profiles.get_profile("tagway")
        assert merged["tspl"]["size_mm"] == [60.0, 30.0]
        # File default stays intact underneath the override.
        assert label_profiles.get_file_profile_sync("tagway")["tspl"]["size_mm"] == [103.0, 36.0]

        restored = await label_profiles.clear_profile_override("tagway")
        assert restored["tspl"]["size_mm"] == [103.0, 36.0]

    asyncio.run(scenario())


def test_layout_edit_moves_printed_positions(fake_db):
    async def scenario():
        await label_profiles.save_profile_override(
            "tagway",
            {"layout": {"text_x_mm": 5.0, "back": {"barcode": {"x_mm": 8.0, "y_mm": 22.0}}}},
        )
        profile = await label_profiles.get_profile("tagway")
        tspl, _ = stock.build_rfid_tspl(SAMPLE_ITEM, profile=profile)
        # 5.0mm @ 300dpi -> 59 dots (front), 8.0mm -> 94, 22.0mm -> 260 (barcode).
        assert 'TEXT 59,35,"3",0,1,1,"RING"' in tspl
        assert 'BARCODE 94,260,"128",34,0,0,2,2,"14001"' in tspl

    asyncio.run(scenario())


def test_save_override_rejects_unknown_profile(fake_db):
    async def scenario():
        with pytest.raises(KeyError):
            await label_profiles.save_profile_override("nope", {"tspl": {"speed": 4}})

    asyncio.run(scenario())


def test_list_profiles_marks_active(fake_db):
    async def scenario():
        rows = await label_profiles.list_profiles()
        by_name = {r["profile"]: r for r in rows}
        assert by_name["srk_tags"]["is_active"] is True
        assert by_name["tagway"]["is_active"] is False
        assert by_name["tagway"]["todo_tune"]  # untuned clone carries its TODO list

    asyncio.run(scenario())


def test_label_profile_routes_registered():
    paths = [route.path for route in stock.router.routes]
    assert any(p.endswith("/label-profiles") for p in paths)
    assert any(p.endswith("/label-profiles/active") for p in paths)
    assert any(p.endswith("/label-profiles/{name}") for p in paths)
    assert any(p.endswith("/label-profiles/{name}/reset") for p in paths)
    assert any(p.endswith("/label-profiles/{name}/preview") for p in paths)


# --------------------------------------------------------------------------- #
# Read-only preview
# --------------------------------------------------------------------------- #
def test_build_without_logo_is_readable():
    tspl, epc = stock.build_rfid_tspl(SAMPLE_ITEM, include_logo=False)
    assert epc == "4E4A00014001"
    assert "BITMAP" not in tspl
    assert tspl.startswith("SIZE 103.0 mm,36.0 mm\n")
    assert tspl.endswith("PRINT 1,1\n")


def test_preview_endpoint_renders_readable_printer_data(fake_db):
    async def scenario():
        result = await stock.preview_label_profile(
            "srk_tags", None, current_user={"username": "vraj", "role": "admin"}
        )
        assert result["profile"] == "srk_tags"
        assert result["rfid_epc"] == "4E4A00014001"
        assert result["size_mm"] == {"width": 103.0, "height": 36.0}
        assert "BITMAP" not in result["tspl"]
        assert 'RFID WRITE,0,H,0,12,EPC,"4E4A00014001"' in result["tspl"]

    asyncio.run(scenario())


def test_preview_endpoint_404_for_unknown_profile(fake_db):
    async def scenario():
        with pytest.raises(stock.HTTPException):
            await stock.preview_label_profile(
                "nope", None, current_user={"username": "vraj", "role": "admin"}
            )

    asyncio.run(scenario())


# --------------------------------------------------------------------------- #
# App-created profiles
# --------------------------------------------------------------------------- #
def test_create_profile_copies_base(fake_db):
    async def scenario():
        created = await label_profiles.create_profile("tagway_2", copy_from="srk_tags", display_name="Tagway 2")
        assert created["profile"] == "tagway_2"
        assert created["display_name"] == "Tagway 2"
        assert created["verified"] is False
        assert created["tspl"]["size_mm"] == [103.0, 36.0]
        assert created["TODO_TUNE"]

        rows = {r["profile"]: r for r in await label_profiles.list_profiles()}
        assert rows["tagway_2"]["custom"] is True
        assert rows["srk_tags"]["custom"] is False

        with pytest.raises(ValueError):
            await label_profiles.create_profile("tagway_2")

    asyncio.run(scenario())


def test_create_profile_normalises_name(fake_db):
    async def scenario():
        created = await label_profiles.create_profile("  My New Tag!! ")
        assert created["profile"] == "my_new_tag"

    asyncio.run(scenario())


def test_delete_only_custom_and_blocked_while_active(fake_db):
    async def scenario():
        with pytest.raises(ValueError):
            await label_profiles.delete_profile("srk_tags")

        await label_profiles.create_profile("temp_tag")
        await label_profiles.set_active_profile_name("temp_tag")
        with pytest.raises(ValueError):
            await label_profiles.delete_profile("temp_tag")

        await label_profiles.set_active_profile_name("srk_tags")
        await label_profiles.delete_profile("temp_tag")
        assert not await label_profiles._profile_exists("temp_tag")

    asyncio.run(scenario())


def test_extra_print_fields_validated():
    ok = label_profiles.validate_profile_update(
        {
            "tspl": {"reference_mm": [0, 0], "print_sets": [1, 1], "clear_buffer": False},
            "layout": {
                "front": {"font": "3"},
                "back": {
                    "barcode": {"height": 40, "narrow": 2, "wide": 3},
                    "charges": {"max_items": 2, "font": "2"},
                },
                "logo": {"max_height_mm": 10, "threshold": 200},
            },
        }
    )
    assert ok["layout"]["back"]["barcode"]["height"] == 40
    assert ok["layout"]["back"]["charges"]["max_items"] == 2
    assert ok["layout"]["logo"]["threshold"] == 200
    assert ok["tspl"]["print_sets"] == [1, 1]

    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"layout": {"back": {"barcode": {"height": 5}}}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"layout": {"front": {"font": "9"}}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"layout": {"logo": {"threshold": 999}}})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tspl": {"print_sets": [0, 1]}})


def test_tag_facts_and_notes_validated():
    ok = label_profiles.validate_profile_update(
        {
            "tag": {"chip": "Alien Higgs 10", "tid_bits": 96, "epc_memory_bits": 128},
            "notes": "Supplier confirms TID is present.",
        }
    )
    assert ok["tag"]["chip"] == "Alien Higgs 10"
    assert ok["tag"]["tid_bits"] == 96
    assert ok["notes"].startswith("Supplier confirms")

    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tag": {"tid_bits": 99999}})


# --------------------------------------------------------------------------- #
# TSPL payload parity / golden
# --------------------------------------------------------------------------- #
FULL_SAMPLE = {
    **SAMPLE_ITEM,
    "addons": [
        {"label": "MC", "amount": 300},
        {"label": "ST", "amount": 4000},
        {"label": "HK", "amount": 200},
        {"label": "OT", "amount": 5598},
        {"label": "FIFTH", "amount": 99},
    ],
}

GOLDEN_TAIL = (
    'TEXT 46,201,"3",0,1,1,"DKDIW9"\n'
    'BARCODE 46,236,"128",34,0,0,2,2,"14001"\n'
    'TEXT 236,236,"3",0,1,1,"S:20"\n'
    'TEXT 46,283,"2",0,1,1,"Rs:5598"\n'
    'TEXT 213,283,"2",0,1,1,"Rs:4000"\n'
    'TEXT 46,319,"2",0,1,1,"Rs:300"\n'
    'TEXT 213,319,"2",0,1,1,"Rs:200"\n'
    "PRINT 1,1\n"
)


def test_back_payload_is_byte_stable():
    """Locks the shop-confirmed back-of-tag layout and the charge grid."""
    tspl, _ = stock.build_rfid_tspl(FULL_SAMPLE)
    assert tspl[tspl.index('TEXT 46,201'):] == GOLDEN_TAIL


def test_charges_are_sorted_desc_and_capped_at_four():
    tail = GOLDEN_TAIL
    # the smallest (99) is dropped, the rest run largest -> smallest
    assert "Rs:99" not in tail
    amounts = [int(x.split("Rs:")[1].split('"')[0]) for x in tail.splitlines() if "Rs:" in x]
    assert amounts == [5598, 4000, 300, 200]


def test_default_build_still_embeds_the_logo_bitmap():
    """The print path must keep the NJ logo; only previews omit it."""
    if stock.Image is None:  # pragma: no cover - PIL is a runtime dependency
        pytest.skip("Pillow not installed")
    printed, _ = stock.build_rfid_tspl(SAMPLE_ITEM)
    assert "BITMAP" in printed
    preview, _ = stock.build_rfid_tspl(SAMPLE_ITEM, include_logo=False)
    assert "BITMAP" not in preview


def test_silver_items_still_build():
    """The profile refactor must not break the silver encoding branch."""
    silver = {
        **SAMPLE_ITEM,
        "metal": "silver",
        "purity": "925",
        "touch": "925",
        "melting": 92.5,
    }
    tspl, epc = stock.build_rfid_tspl(silver)
    assert epc == "4E4A00014001"
    assert 'TEXT 46,35,"3",0,1,1,"RING"' in tspl


# --------------------------------------------------------------------------- #
# Input edge cases
# --------------------------------------------------------------------------- #
def test_create_rejects_name_that_normalises_onto_a_shipped_tag(fake_db):
    async def scenario():
        with pytest.raises(ValueError):
            await label_profiles.create_profile("SRK Tags")

    asyncio.run(scenario())


def test_profile_name_edges():
    with pytest.raises(ValueError):
        label_profiles.normalise_profile_name("!!!")
    with pytest.raises(ValueError):
        label_profiles.normalise_profile_name("a" * 41)
    assert label_profiles.normalise_profile_name("  Tagway   68x26 ") == "tagway_68x26"


def test_update_with_only_unknown_fields_is_rejected():
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"foo": 1})
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"layout": {"nope": 1}})


def test_gap_must_have_two_values():
    with pytest.raises(ValueError):
        label_profiles.validate_profile_update({"tspl": {"gap_inch": [0.1, 0, 0]}})


def test_custom_profile_supports_overrides_and_cleanup(fake_db):
    async def scenario():
        await label_profiles.create_profile("temp_tag")

        await label_profiles.save_profile_override("temp_tag", {"tspl": {"size_mm": [50, 25]}})
        assert (await label_profiles.get_profile("temp_tag"))["tspl"]["size_mm"] == [50.0, 25.0]

        # "Undo edits" returns a custom tag to its own base, not the shipped file
        restored = await label_profiles.clear_profile_override("temp_tag")
        assert restored["tspl"]["size_mm"] == [103.0, 36.0]

        # deleting the tag also clears any override left behind
        await label_profiles.save_profile_override("temp_tag", {"tspl": {"speed": 4}})
        await label_profiles.delete_profile("temp_tag")
        assert "temp_tag" not in await label_profiles._get_overrides()

    asyncio.run(scenario())
