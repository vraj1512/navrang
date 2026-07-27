from app.permissions import (
    assigned_permissions_for_user,
    expand_permission_ids,
    invalid_permission_ids,
    is_time_within_login_window,
    normalize_permission_ids,
    role_is_allowed,
    user_has_permission,
)


def test_legacy_module_ids_are_canonicalized_for_existing_staff():
    assigned = normalize_permission_ids(["module2", "module3", "module7"])

    assert assigned == ["jewellery", "settlements", "installments"]
    assert invalid_permission_ids(["module2", "module3", "module7"]) == []


def test_legacy_staff_keeps_pre_v2_open_workspaces_until_first_admin_save():
    assigned = set(assigned_permissions_for_user({
        "role": "staff",
        "allowed_modules": ["module2", "module7"],
    }))

    assert {"jewellery", "installments", "pos", "billing", "customers", "customer_finance", "suppliers"} <= assigned


def test_v2_staff_uses_only_explicit_assignments():
    assigned = assigned_permissions_for_user({
        "role": "staff",
        "access_version": 2,
        "allowed_modules": ["jewellery"],
    })

    assert assigned == ["jewellery"]


def test_coarse_pos_module_keeps_historical_billing_baseline():
    effective = set(expand_permission_ids(["pos"]))

    assert {"billing.create", "billing.finalize", "billing.manage_estimates"} <= effective


def test_narrow_action_reveals_workspace_without_granting_other_actions():
    effective = set(expand_permission_ids(["billing.view"]))

    assert "billing" in effective
    assert "billing.view" in effective
    assert "billing.manage_estimates" not in effective
    assert "billing.finalize" not in effective


def test_sensitive_action_gets_required_view_support_without_draft_management():
    effective = set(expand_permission_ids(["billing.edit_finalized"]))

    assert "billing.view" in effective
    assert "billing" in effective
    assert "billing.manage_estimates" not in effective


def test_stock_delete_gets_view_support_without_edit_or_melt():
    effective = set(expand_permission_ids(["stock.delete"]))

    assert "stock.view" in effective
    assert "stock.edit" not in effective
    assert "stock.melt" not in effective


def test_critical_billing_and_stock_actions_are_not_implied_by_broad_modules():
    effective = set(expand_permission_ids(["billing", "inventory_write"]))

    assert "billing.edit_finalized" not in effective
    assert "billing.delete_finalized" not in effective
    assert "stock.delete" not in effective
    assert "stock.melt" not in effective


def test_admin_bypasses_capability_checks():
    assert user_has_permission({"role": "admin", "allowed_modules": []}, "stock.melt")


def test_overnight_login_windows_are_supported():
    assert is_time_within_login_window("22:30", "20:00", "06:00")
    assert is_time_within_login_window("05:30", "20:00", "06:00")
    assert not is_time_within_login_window("12:00", "20:00", "06:00")


def test_manager_inherits_staff_route_eligibility_but_not_admin():
    assert role_is_allowed("manager", ["admin", "staff"])
    assert not role_is_allowed("manager", ["admin"])


def test_unknown_permission_ids_are_rejected():
    assert invalid_permission_ids(["billing.view", "made_up_permission"]) == ["made_up_permission"]
