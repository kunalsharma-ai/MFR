"use client";
// Issue #171: the Payment methods section of My Account, drawn with the hub's own tokens so it reads in light, dark
// and night (the legacy MUI block used white text on translucent white and vanished in light mode).
// The logic is the legacy one, unchanged (myaccount/legacy.jsx Payment): the methods come from
// GET /api/v1/option/payment-method, the saved details from POST /api/v1/me, a save PATCHes /api/v1/me/answer with every
// detail, and the star sets "payment-method-primary" (only for a method whose details are filled in).
import React from "react";
import { api, loadData } from "@/util";
import { useMember } from "@/Context";
import { useToast } from "@/hooks";
import Icon from "./icons.jsx";
import { t } from "./strings";

const FIELDS = {
  "wire-transfer": [
    { key: "bankName", label: "Bank", placeholder: "Enter bank name" },
    { key: "ifsc", label: "IFSC/IBAN/SWIFT", placeholder: "Enter IFSC/IBAN/SWIFT code" },
    { key: "bankAccount", label: "Account Number", placeholder: "Enter account number" },
  ],
  upi: [{ key: "upiAccount", label: "VPA", placeholder: "Enter UPI ID" }],
  paypal: [{ key: "paypalAccount", label: "PayPal Email", placeholder: "Enter PayPal email" }],
  "amazon-gift-card": [{ key: "amazonAccount", label: "Amazon ID", placeholder: "Enter Amazon Giftcard ID" }],
};
const ICONS = { "wire-transfer": "briefcase", upi: "send", paypal: "wallet", "amazon-gift-card": "gift" };

// a saved detail is shown partly hidden: an email keeps its first 2 letters and its domain, anything else its last 4
const masked = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  const at = s.indexOf("@");
  if (at > 0) return `${s.slice(0, Math.min(2, at))}•••${s.slice(at)}`;
  return s.length <= 4 ? "••••" : `•••• ${s.slice(-4)}`;
};

export default function PaymentMethods() {
  const [options, setOptions] = React.useState([]);
  const [payment, setPayment] = React.useState({});
  const [editing, setEditing] = React.useState(null);
  const [backup, setBackup] = React.useState({});
  const [primary, setPrimary] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const member = useMember();

  React.useEffect(() => {
    loadData(api.get(`/api/v1/option/payment-method`), (resp) => setOptions(Array.isArray(resp?.data) ? resp.data : []), () => {});
  }, []);
  React.useEffect(() => {
    api
      .post(`/api/v1/me`, {
        questions: [
          "payment-method",
          "payment-method-bank-ifsc",
          "payment-method-bank-account",
          "payment-method-bank-name",
          "payment-method-amazon",
          "payment-method-paypal",
          "payment-method-upi",
          "payment-method-primary",
        ],
      })
      .then((resp) => {
        const data = resp?.data || {};
        setPayment({
          method: data["payment-method"],
          ifsc: data["payment-method-bank-ifsc"],
          bankAccount: data["payment-method-bank-account"],
          bankName: data["payment-method-bank-name"],
          amazonAccount: data["payment-method-amazon"],
          paypalAccount: data["payment-method-paypal"],
          upiAccount: data["payment-method-upi"],
        });
        setPrimary(data["payment-method-primary"] || null);
      })
      .catch((err) => console.error(err));
  }, []);

  const hasData = (m) => {
    const f = FIELDS[m] || [];
    return f.length > 0 && f.every((x) => payment[x.key]?.toString().trim());
  };
  const change = (key) => (e) => setPayment((p) => ({ ...p, [key]: e.target.value }));
  const edit = (m) => { setBackup((b) => ({ ...b, [m]: { ...payment } })); setEditing(m); };
  const cancel = (m) => { if (backup[m]) setPayment(backup[m]); setEditing(null); };
  const save = async (m) => {
    setSaving(true);
    try {
      const resp = await api.patch(`/api/v1/me/answer`, {
        "payment-method-bank-ifsc": payment.ifsc,
        "payment-method-bank-account": payment.bankAccount,
        "payment-method-bank-name": payment.bankName,
        "payment-method-amazon": payment.amazonAccount,
        "payment-method-paypal": payment.paypalAccount,
        "payment-method-upi": payment.upiAccount,
      });
      useToast(resp);
      if (primary && !hasData(primary)) {
        setPrimary(null);
        await api.patch(`/api/v1/me/answer`, { "payment-method-primary": "" });
      }
      await member?.Reload?.();
    } catch (error) {
      console.error(`Failed to update payment method ${m}:`, error);
    } finally {
      setSaving(false);
      setEditing(null);
    }
  };
  const makePrimary = async (m) => {
    if (!hasData(m)) { useToast({ status: "error", message: "Please fill in the details first." }); return; }
    if (primary === m) return;
    const previous = primary;
    setPrimary(m);
    try {
      useToast(await api.patch(`/api/v1/me/answer`, { "payment-method-primary": m }));
    } catch (error) {
      console.error(`Failed to set primary payment method:`, error);
      setPrimary(previous);
    }
  };

  const sorted = React.useMemo(
    () => [...options].sort((a, b) => (a.value === primary ? -1 : b.value === primary ? 1 : 0)),
    [options, primary],
  );

  if (!sorted.length) return <p className="k-note">{t("c.loading")}</p>;
  return (
    <ul className="pay-list">
      {sorted.map((o) => {
        const m = o.value;
        const fields = FIELDS[m] || [];
        const filled = hasData(m);
        const isPrimary = primary === m;
        const isEditing = editing === m;
        return (
          <li key={m} className={`pay-card${filled ? " on" : ""}${isPrimary ? " is-primary" : ""}${isEditing ? " is-editing" : ""}`}>
            <div className="pay-head">
              <span className="pay-logo" aria-hidden="true"><Icon name={ICONS[m] || "wallet"} size={18} /></span>
              <span className="pay-name">
                <b>{o.label}</b>
                <small className={filled ? "ok" : ""}>
                  {isPrimary ? "Primary method" : filled ? "Added" : "Not added yet"}
                </small>
              </span>
              <button
                type="button"
                className={`pay-star${isPrimary ? " on" : ""}`}
                aria-pressed={isPrimary}
                aria-label={isPrimary ? `${o.label} is your primary method` : `Make ${o.label} your primary method`}
                title={isPrimary ? "Primary method" : filled ? "Make primary" : "Add the details first"}
                onClick={() => makePrimary(m)}
              >
                <Icon name="star" size={16} />
              </button>
            </div>

            {isEditing ? (
              <form className="pay-form" onSubmit={(e) => { e.preventDefault(); save(m); }}>
                {fields.map((f, i) => (
                  <label key={f.key} className="pay-field">
                    <span>{f.label}</span>
                    <input value={payment[f.key] || ""} onChange={change(f.key)} placeholder={f.placeholder} autoFocus={i === 0} autoComplete="off" />
                  </label>
                ))}
                <div className="pay-actions">
                  <button type="submit" className="h-btn h-btn-primary" disabled={saving}>{saving ? t("c.saving") : t("c.save")}</button>
                  <button type="button" className="h-btn h-btn-ghost" onClick={() => cancel(m)} disabled={saving}>{t("c.cancel")}</button>
                </div>
              </form>
            ) : (
              <>
                {filled ? (
                  <dl className="pay-values">
                    {fields.map((f) => (
                      <div key={f.key}><dt>{f.label}</dt><dd>{masked(payment[f.key])}</dd></div>
                    ))}
                  </dl>
                ) : null}
                <div className="pay-actions">
                  <button type="button" className="h-btn h-btn-soft" onClick={() => edit(m)}>
                    <Icon name={filled ? "sliders" : "plus"} size={14} /> {filled ? t("c.edit") : "Add details"}
                  </button>
                </div>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
