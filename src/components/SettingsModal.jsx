import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import FieldGroup from "./FieldGroup";
import { EVAL_PRESETS, WEIGHT_LABELS, normalizeEvalWeights } from "../utils/careerValueModel";
import styles from './SettingsModal.module.css';

const GERMAN_LEVELS = ["none", "basic", "conversational", "fluent"];

export default function SettingsModal({ open, onClose, profile, defaultProfile, onSave }) {
  const [form, setForm] = useState(() => ({ ...profile }));
  const [skillsText, setSkillsText] = useState(() =>
    Array.isArray(profile?.targetSkills) ? profile.targetSkills.join(", ") : ""
  );
  const [lookupStatus, setLookupStatus] = useState(null); // null | "loading" | "ok" | "error"
  const lookupControllerRef = useRef(null);

  useEffect(() => {
    if (!open) {
      lookupControllerRef.current?.abort();
      return;
    }
    setForm(JSON.parse(JSON.stringify(profile)));
    setSkillsText(Array.isArray(profile?.targetSkills) ? profile.targetSkills.join(", ") : "");
    setLookupStatus(null);
  }, [open, profile]);

  const update = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const updateHome = (k, v) => setForm(p => ({ ...p, home: { ...p.home, [k]: v } }));
  const currentWeights = normalizeEvalWeights(form.evalWeights);

  const applyPreset = (presetId) => {
    const preset = EVAL_PRESETS[presetId];
    if (!preset) return;
    setForm(p => ({ ...p, evalPreset: presetId, evalWeights: { ...preset.weights } }));
  };

  const updateWeight = (key, value) => {
    const num = Math.max(0, Math.min(60, parseInt(value, 10) || 0));
    setForm(p => ({
      ...p,
      evalPreset: "custom",
      evalWeights: { ...currentWeights, [key]: num },
    }));
  };

  const handleSave = () => {
    const parsedSkills = skillsText
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    onSave({
      ...form,
      targetSkills: parsedSkills.length > 0 ? parsedSkills : undefined,
    });
    onClose();
  };

  const handleLoadSample = () => {
    setForm({ ...defaultProfile });
    setSkillsText(Array.isArray(defaultProfile?.targetSkills) ? defaultProfile.targetSkills.join(", ") : "");
  };

  const handleLookupAddress = async () => {
    const addr = form.home?.address;
    if (!addr || addr.trim().length < 3) return;
    lookupControllerRef.current?.abort();
    lookupControllerRef.current = new AbortController();
    setLookupStatus("loading");
    try {
      const q = encodeURIComponent(`${addr}, Vienna, Austria`);
      const url = `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1&addressdetails=1`;
      const signal = typeof AbortSignal.any === "function"
        ? AbortSignal.any([lookupControllerRef.current.signal, AbortSignal.timeout(8000)])
        : lookupControllerRef.current.signal;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (data.length > 0) {
        const lat = Math.round(parseFloat(data[0].lat) * 10000) / 10000;
        const lng = Math.round(parseFloat(data[0].lon) * 10000) / 10000;
        setForm(p => ({ ...p, home: { ...p.home, lat, lng } }));
        setLookupStatus("ok");
      } else {
        setLookupStatus("error");
      }
    } catch (error) {
      if (error.name === "AbortError") return;
      setLookupStatus("error");
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Profile Settings">
      <div className={styles.grid2}>
        <FieldGroup label="German Level">
          <select
            className={styles.input}
            value={form.germanLevel || "none"}
            onChange={e => update("germanLevel", e.target.value)}
            aria-label="German level"
          >
            {GERMAN_LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </FieldGroup>
        <FieldGroup label="Minimum Estimated Salary (€k)">
          <input
            type="number"
            min="0"
            max="200"
            className={styles.input}
            value={form.salaryFloor ?? ""}
            onChange={e => update("salaryFloor", parseInt(e.target.value, 10) || 0)}
          />
        </FieldGroup>
      </div>

      <div className={styles.grid2}>
        <FieldGroup label="Target Salary Goal (€k)">
          <input
            type="number"
            min="0"
            max="200"
            className={styles.input}
            value={form.salaryTarget ?? ""}
            onChange={e => update("salaryTarget", parseInt(e.target.value, 10) || 0)}
          />
        </FieldGroup>
        <FieldGroup label="Max Commute Distance (km)">
          <input
            type="number"
            min="1"
            max="60"
            className={styles.input}
            value={form.maxCommuteKm ?? 15}
            onChange={e => update("maxCommuteKm", parseInt(e.target.value, 10) || 15)}
          />
        </FieldGroup>
      </div>

      <FieldGroup label="Priority Tech Skills (for Match Score)">
        <input
          type="text"
          className={styles.input}
          value={skillsText}
          onChange={e => setSkillsText(e.target.value)}
          placeholder="e.g. Playwright, TypeScript, Python, CI/CD, Docker"
        />
      </FieldGroup>

      <div className={styles.preferenceHint}>Saving updates your vacancy filters, commute rings, and Move Score weights.</div>

      <div className={styles.sectionHeader}>Career Move Model Weights</div>
      <div className={styles.presetRow} role="group" aria-label="Evaluation weight presets">
        {Object.values(EVAL_PRESETS).map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => applyPreset(p.id)}
            aria-pressed={(form.evalPreset || "balanced") === p.id}
            className={`${styles.presetBtn} ${(form.evalPreset || "balanced") === p.id ? styles.presetBtnActive : ""}`}
            title={p.description}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className={styles.weightsGrid}>
        {Object.entries(WEIGHT_LABELS).map(([key, label]) => (
          <label key={key} className={styles.weightRow}>
            <span className={styles.weightMeta}>
              <span>{label}</span>
              <span className={styles.weightVal}>{currentWeights[key]}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="50"
              step="1"
              value={form.evalWeights?.[key] ?? currentWeights[key]}
              onChange={e => updateWeight(key, e.target.value)}
              className={styles.slider}
            />
          </label>
        ))}
      </div>

      <div className={styles.sectionHeader}>Home Location</div>
      <FieldGroup label="Address">
        <div className={styles.addressRow}>
          <input
            className={styles.input}
            value={form.home?.address || ""}
            onChange={e => { updateHome("address", e.target.value); setLookupStatus(null); }}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleLookupAddress(); } }}
            placeholder="e.g. Rennweg 97, 1030 Wien"
          />
          <button
            type="button"
            onClick={handleLookupAddress}
            disabled={lookupStatus === "loading"}
            className={styles.lookupButton}
          >
            {lookupStatus === "loading" ? "..." : "Lookup"}
          </button>
        </div>
        {lookupStatus === "ok" && (
          <div className={styles.lookupSuccess}>Coordinates updated</div>
        )}
        {lookupStatus === "error" && (
          <div className={styles.lookupError}>Address not found -- try a more specific address</div>
        )}
      </FieldGroup>
      <div className={styles.grid2}>
        <FieldGroup label="Latitude">
          <input
            type="number"
            step="0.0001"
            className={styles.input}
            value={form.home?.lat ?? ""}
            onChange={e => updateHome("lat", parseFloat(e.target.value) || 0)}
          />
        </FieldGroup>
        <FieldGroup label="Longitude">
          <input
            type="number"
            step="0.0001"
            className={styles.input}
            value={form.home?.lng ?? ""}
            onChange={e => updateHome("lng", parseFloat(e.target.value) || 0)}
          />
        </FieldGroup>
      </div>
      <div className={styles.coordHint}>
        You can also drag the home pin on the map to set your location.
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={handleLoadSample} className={styles.sampleButton}>Load sample profile</button>
        <button type="button" onClick={onClose} className={styles.cancelButton}>Cancel</button>
        <button type="button" onClick={handleSave} className={styles.saveButton}>Save</button>
      </div>
    </Modal>
  );
}
