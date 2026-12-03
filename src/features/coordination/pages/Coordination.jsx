import { useEffect, useMemo, useState } from "react";
import styles from "./Coordination.module.css";

const API = "/api";

function safeGetStorage(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

async function apiFetch(path, options = {}) {
	const token = safeGetStorage("token");
	const res = await fetch(`${API}${path}`, {
		...options,
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...(options.headers ?? {}),
		},
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.message || `Błąd ${res.status}`);
	return data;
}

const isSessionActive = (s) =>
	Boolean(s?.isActive ?? s?.active ?? s?.is_active ?? s?.status === "active");

const ALL_TABS = [
	{ key: "sessions", label: "Posiedzenia", adminOnly: true },
	{ key: "members", label: "Członkowie", adminOnly: true },
	{ key: "assign", label: "Przypisanie", adminOnly: true },
	{ key: "resolutions", label: "Uchwały", adminOnly: false },
];

export default function Coordination() {
	const [isAdmin, setIsAdmin] = useState(false);
	const [roleLoaded, setRoleLoaded] = useState(false);
	const [tab, setTab] = useState("resolutions");

	useEffect(() => {
		let active = true;
		(async () => {
			try {
				const me = await apiFetch("/auth/me");
				if (!active) return;
				const admin =
					me?.role === "admin" ||
					me?.permissions?.includes("MANAGE_VOTINGS") === true;
				setIsAdmin(admin);
				setTab(admin ? "sessions" : "resolutions");
			} catch {
				if (!active) return;
				setIsAdmin(false);
				setTab("resolutions");
			} finally {
				if (active) setRoleLoaded(true);
			}
		})();
		return () => {
			active = false;
		};
	}, []);

	const visibleTabs = useMemo(
		() => ALL_TABS.filter((t) => !t.adminOnly || isAdmin),
		[isAdmin],
	);

	const activeTab = useMemo(() => {
		if (!isAdmin) return "resolutions";
		return visibleTabs.some((t) => t.key === tab) ? tab : "sessions";
	}, [isAdmin, visibleTabs, tab]);

	if (!roleLoaded) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie…</p>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>Parlament Młodych RP</p>
					<h1 className={styles.title}>
						{isAdmin ? "Koordynacja" : "Poprawki"}
					</h1>
				</div>
				<p className={styles.subtitle}>
					{isAdmin
						? "Zarządzanie posiedzeniami, członkami, przypisaniem i uchwałami."
						: "Przegląd uchwał i poprawek."}
				</p>
			</header>

			<nav className={styles.tabs} role="tablist" aria-label="Sekcje">
				{visibleTabs.map((t) => (
					<button
						key={t.key}
						type="button"
						role="tab"
						aria-selected={activeTab === t.key}
						className={`${styles.tab} ${activeTab === t.key ? styles.tabActive : ""}`}
						onClick={() => setTab(t.key)}
					>
						{t.label}
					</button>
				))}
			</nav>

			{isAdmin && activeTab === "sessions" && <SessionsPanel />}
			{isAdmin && activeTab === "members" && <MembersPanel />}
			{isAdmin && activeTab === "assign" && <AssignPanel />}
			{activeTab === "resolutions" && <ResolutionsPanel />}
		</div>
	);
}

/* ─────────────────────────────────────────────
   Panel: Posiedzenia
   ───────────────────────────────────────────── */

function SessionsPanel() {
	const [sessions, setSessions] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [form, setForm] = useState({
		name: "",
		date: "",
		city: "",
		number: "",
	});
	const [saving, setSaving] = useState(false);
	const [togglingId, setTogglingId] = useState(null);
	const [message, setMessage] = useState("");

	const load = async () => {
		setLoading(true);
		setError("");
		try {
			const data = await apiFetch("/coordination/sessions");
			setSessions(Array.isArray(data) ? data : []);
		} catch (e) {
			setError(e.message);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		load();
	}, []);

	const handleCreate = async (e) => {
		e.preventDefault();
		setSaving(true);
		setError("");
		setMessage("");
		try {
			await apiFetch("/coordination/sessions", {
				method: "POST",
				body: JSON.stringify({
					name: form.name,
					date: form.date || null,
					city: form.city || null,
					number: form.number || null,
				}),
			});
			setForm({ name: "", date: "", city: "", number: "" });
			setMessage("Posiedzenie dodane.");
			await load();
		} catch (e) {
			setError(e.message);
		} finally {
			setSaving(false);
		}
	};

	const handleDelete = async (id) => {
		if (!confirm("Usunąć to posiedzenie?")) return;
		setError("");
		setMessage("");
		try {
			await apiFetch(`/coordination/sessions/${id}`, { method: "DELETE" });
			setMessage("Posiedzenie usunięte.");
			await load();
		} catch (e) {
			setError(e.message);
		}
	};

	const handleToggleActive = async (session) => {
		const currentlyActive = isSessionActive(session);
		const confirmText = currentlyActive
			? "Dezaktywować to posiedzenie?"
			: "Ustawić to posiedzenie jako aktywne?";
		if (!confirm(confirmText)) return;

		setTogglingId(session.id);
		setError("");
		setMessage("");
		try {
			if (currentlyActive) {
				await apiFetch(`/coordination/sessions/${session.id}/deactivate`, {
					method: "POST",
					body: JSON.stringify({}),
				});
				setMessage("Posiedzenie dezaktywowane.");
			} else {
				await apiFetch(`/coordination/sessions/${session.id}/activate`, {
					method: "POST",
					body: JSON.stringify({}),
				});
				setMessage("Posiedzenie aktywowane.");
			}
			await load();
		} catch (e) {
			setError(e.message);
		} finally {
			setTogglingId(null);
		}
	};

	return (
		<section className={styles.panel}>
			<div className={styles.panelGrid}>
				<div className={styles.panelMain}>
					<header className={styles.sectionHead}>
						<h2 className={styles.sectionTitle}>Lista posiedzeń</h2>
						<span className={styles.sectionMeta}>{sessions.length}</span>
					</header>

					{loading && <p className={styles.muted}>Ładowanie…</p>}
					{error && <div className={styles.error}>{error}</div>}
					{message && <div className={styles.success}>{message}</div>}

					{!loading && sessions.length === 0 && (
						<div className={styles.empty}>
							<p className={styles.emptyTitle}>Brak posiedzeń</p>
							<p className={styles.emptyText}>
								Dodaj pierwsze posiedzenie w formularzu obok.
							</p>
						</div>
					)}

					{!loading && sessions.length > 0 && (
						<div className={styles.tableWrap}>
							<table className={styles.table}>
								<thead>
									<tr>
										<th className={styles.th}>ID</th>
										<th className={styles.th}>Nazwa</th>
										<th className={styles.th}>Data</th>
										<th className={styles.th}>Miasto</th>
										<th className={styles.th}>Posłów</th>
										<th className={styles.th}>Status</th>
										<th className={styles.th}>Akcje</th>
									</tr>
								</thead>
								<tbody>
									{sessions.map((s) => {
										const active = isSessionActive(s);
										const busy = togglingId === s.id;
										return (
											<tr key={s.id} className={styles.tr}>
												<td className={styles.td}>{s.id}</td>
												<td className={styles.td}>
													<strong>{s.name}</strong>
												</td>
												<td className={styles.td}>{s.date ?? "—"}</td>
												<td className={styles.td}>{s.city ?? "—"}</td>
												<td className={styles.td}>
													{s.parliamentariansCount ?? 0}
												</td>
												<td className={styles.td}>
													<span
														className={`${styles.pill} ${active ? styles["pill--ok"] : styles["pill--neutral"]
															}`}
													>
														{active ? "Aktywne" : "Nieaktywne"}
													</span>
												</td>
												<td className={styles.td}>
													<div className={styles.actions}>
														<button
															type="button"
															className={styles.btnGhost}
															disabled={busy}
															onClick={() => handleToggleActive(s)}
														>
															{busy
																? "Przetwarzanie…"
																: active
																	? "Dezaktywuj"
																	: "Aktywuj"}
														</button>
														<button
															type="button"
															className={styles.btnDanger}
															disabled={busy}
															onClick={() => handleDelete(s.id)}
														>
															Usuń
														</button>
													</div>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					)}
				</div>

				<aside className={styles.panelSide}>
					<div className={styles.cardBox}>
						<h2 className={styles.sectionTitle}>Dodaj posiedzenie</h2>
						<form className={styles.form} onSubmit={handleCreate}>
							<label className={styles.field}>
								<span className={styles.label}>Nazwa *</span>
								<input
									className={styles.input}
									value={form.name}
									onChange={(e) => setForm({ ...form, name: e.target.value })}
									required
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Data</span>
								<input
									className={styles.input}
									value={form.date}
									onChange={(e) => setForm({ ...form, date: e.target.value })}
									placeholder="19.09.2026"
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Miasto</span>
								<input
									className={styles.input}
									value={form.city}
									onChange={(e) => setForm({ ...form, city: e.target.value })}
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Numer</span>
								<input
									className={styles.input}
									value={form.number}
									onChange={(e) => setForm({ ...form, number: e.target.value })}
								/>
							</label>
							<button
								type="submit"
								className={styles.btnPrimary}
								disabled={saving}
							>
								{saving ? "Zapisywanie…" : "Dodaj posiedzenie"}
							</button>
						</form>
					</div>
				</aside>
			</div>
		</section>
	);
}

/* ─────────────────────────────────────────────
   Panel: Członkowie
   ───────────────────────────────────────────── */

function MembersPanel() {
	const [users, setUsers] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [form, setForm] = useState({
		username: "",
		name: "",
		role: "member",
		club: "",
		group: "",
	});
	const [saving, setSaving] = useState(false);
	const [message, setMessage] = useState("");

	const load = async () => {
		setLoading(true);
		setError("");
		try {
			const data = await apiFetch("/users");
			setUsers(Array.isArray(data) ? data : []);
		} catch (e) {
			setError(e.message);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		load();
	}, []);

	const handleCreate = async (e) => {
		e.preventDefault();
		setSaving(true);
		setError("");
		setMessage("");
		try {
			await apiFetch("/users", {
				method: "POST",
				body: JSON.stringify({
					username: form.username,
					name: form.name,
					role: form.role,
					club: form.club || null,
					group: form.group || null,
				}),
			});
			setForm({
				username: "",
				name: "",
				role: "member",
				club: "",
				group: "",
			});
			setMessage("Członek dodany (hasło startowe: haslo123).");
			await load();
		} catch (e) {
			setError(e.message);
		} finally {
			setSaving(false);
		}
	};

	const handleRoleChange = async (id, role) => {
		try {
			await apiFetch(`/users/${id}`, {
				method: "PATCH",
				body: JSON.stringify({ role }),
			});
			await load();
		} catch (e) {
			setError(e.message);
		}
	};

	return (
		<section className={styles.panel}>
			<div className={styles.panelGrid}>
				<div className={styles.panelMain}>
					<header className={styles.sectionHead}>
						<h2 className={styles.sectionTitle}>Lista członków</h2>
						<span className={styles.sectionMeta}>{users.length}</span>
					</header>

					{loading && <p className={styles.muted}>Ładowanie…</p>}
					{error && <div className={styles.error}>{error}</div>}
					{message && <div className={styles.success}>{message}</div>}

					{!loading && users.length === 0 && (
						<div className={styles.empty}>
							<p className={styles.emptyTitle}>Brak członków</p>
							<p className={styles.emptyText}>
								Dodaj pierwszego członka w formularzu obok.
							</p>
						</div>
					)}

					{!loading && users.length > 0 && (
						<div className={styles.tableWrap}>
							<table className={styles.table}>
								<thead>
									<tr>
										<th className={styles.th}>ID</th>
										<th className={styles.th}>Nazwa</th>
										<th className={styles.th}>Username</th>
										<th className={styles.th}>Klub</th>
										<th className={styles.th}>Rola</th>
									</tr>
								</thead>
								<tbody>
									{users.map((u) => (
										<tr key={u.id} className={styles.tr}>
											<td className={styles.td}>{u.id}</td>
											<td className={styles.td}>
												<strong>{u.name}</strong>
											</td>
											<td className={styles.td}>{u.username}</td>
											<td className={styles.td}>{u.club ?? "—"}</td>
											<td className={styles.td}>
												<select
													className={styles.selectCompact}
													value={u.role}
													onChange={(e) => handleRoleChange(u.id, e.target.value)}
												>
													<option value="member">Członek</option>
													<option value="admin">Administrator</option>
													<option value="marshal">Marszałek</option>
												</select>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</div>

				<aside className={styles.panelSide}>
					<div className={styles.cardBox}>
						<h2 className={styles.sectionTitle}>Dodaj członka</h2>
						<form className={styles.form} onSubmit={handleCreate}>
							<label className={styles.field}>
								<span className={styles.label}>Username *</span>
								<input
									className={styles.input}
									value={form.username}
									onChange={(e) => setForm({ ...form, username: e.target.value })}
									required
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Imię i nazwisko *</span>
								<input
									className={styles.input}
									value={form.name}
									onChange={(e) => setForm({ ...form, name: e.target.value })}
									required
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Rola</span>
								<select
									className={styles.select}
									value={form.role}
									onChange={(e) => setForm({ ...form, role: e.target.value })}
								>
									<option value="member">Członek</option>
									<option value="admin">Administrator</option>
									<option value="marshal">Marszałek</option>
								</select>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Klub</span>
								<input
									className={styles.input}
									value={form.club}
									onChange={(e) => setForm({ ...form, club: e.target.value })}
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.label}>Grupa</span>
								<input
									className={styles.input}
									value={form.group}
									onChange={(e) => setForm({ ...form, group: e.target.value })}
								/>
							</label>
							<button
								type="submit"
								className={styles.btnPrimary}
								disabled={saving}
							>
								{saving ? "Zapisywanie…" : "Dodaj członka"}
							</button>
						</form>
					</div>
				</aside>
			</div>
		</section>
	);
}

/* ─────────────────────────────────────────────
   Panel: Przypisanie parlamentarzystów
   ───────────────────────────────────────────── */

function AssignPanel() {
	const [sessions, setSessions] = useState([]);
	const [selectedSessionId, setSelectedSessionId] = useState("");
	const [parliamentarians, setParliamentarians] = useState([]);
	const [assigned, setAssigned] = useState([]);
	const [selectedIds, setSelectedIds] = useState(new Set());
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const [message, setMessage] = useState("");

	useEffect(() => {
		(async () => {
			try {
				const data = await apiFetch("/coordination/sessions");
				const list = Array.isArray(data) ? data : [];
				setSessions(list);
				if (list.length > 0) setSelectedSessionId(String(list[0].id));
			} catch (e) {
				setError(e.message);
			}
		})();
	}, []);

	useEffect(() => {
		if (!selectedSessionId) return;
		(async () => {
			setLoading(true);
			setError("");
			try {
				const [parlRes, assignedRes] = await Promise.all([
					apiFetch("/parliamentarians"),
					apiFetch(
						`/coordination/sessions/${selectedSessionId}/parliamentarians`,
					),
				]);
				const all = [
					...(parlRes.parliamentarians ?? []),
					...(parlRes.unaffiliated ?? []),
				];
				setParliamentarians(all);
				setAssigned(Array.isArray(assignedRes) ? assignedRes : []);
				setSelectedIds(new Set(assignedRes.map((a) => a.parliamentarianId)));
			} catch (e) {
				setError(e.message);
			} finally {
				setLoading(false);
			}
		})();
	}, [selectedSessionId]);

	const toggle = (id) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const handleSave = async () => {
		if (!selectedSessionId) return;
		setSaving(true);
		setError("");
		setMessage("");
		try {
			await apiFetch(
				`/coordination/sessions/${selectedSessionId}/parliamentarians`,
				{
					method: "POST",
					body: JSON.stringify({
						parliamentarianIds: Array.from(selectedIds),
					}),
				},
			);
			setMessage("Przypisanie zapisane.");
		} catch (e) {
			setError(e.message);
		} finally {
			setSaving(false);
		}
	};

	const presentMap = new Map(
		assigned.map((a) => [a.parliamentarianId, a.present]),
	);

	const togglePresent = async (pid, present) => {
		try {
			await apiFetch(
				`/coordination/sessions/${selectedSessionId}/parliamentarians/${pid}`,
				{
					method: "PATCH",
					body: JSON.stringify({ present }),
				},
			);
			setAssigned((prev) =>
				prev.map((a) => (a.parliamentarianId === pid ? { ...a, present } : a)),
			);
		} catch (e) {
			setError(e.message);
		}
	};

	return (
		<section className={styles.panel}>
			<div className={styles.controlsBar}>
				<label className={styles.field}>
					<span className={styles.label}>Posiedzenie</span>
					<select
						className={styles.select}
						value={selectedSessionId}
						onChange={(e) => setSelectedSessionId(e.target.value)}
					>
						<option value="">— wybierz —</option>
						{sessions.map((s) => (
							<option key={s.id} value={s.id}>
								#{s.id} — {s.name} ({s.date ?? "brak daty"})
							</option>
						))}
					</select>
				</label>
			</div>

			{error && <div className={styles.error}>{error}</div>}
			{message && <div className={styles.success}>{message}</div>}

			{loading && <p className={styles.muted}>Ładowanie…</p>}

			{!loading && selectedSessionId && (
				<>
					<div className={styles.assignHeader}>
						<p className={styles.assignSummary}>
							Wybrano <strong>{selectedIds.size}</strong> z{" "}
							<strong>{parliamentarians.length}</strong> parlamentarzystów.
						</p>
						<button
							type="button"
							className={styles.btnPrimary}
							onClick={handleSave}
							disabled={saving}
						>
							{saving ? "Zapisywanie…" : "Zapisz przypisanie"}
						</button>
					</div>

					<div className={styles.tableWrap}>
						<table className={styles.table}>
							<thead>
								<tr>
									<th className={styles.th}>#</th>
									<th className={styles.th}>Imię i nazwisko</th>
									<th className={styles.th}>Klub</th>
									<th className={styles.th}>Przypisany</th>
									<th className={styles.th}>Obecny</th>
								</tr>
							</thead>
							<tbody>
								{parliamentarians.map((p) => {
									const isAssigned = selectedIds.has(p.id);
									const isPresent = presentMap.get(p.id) ?? false;
									return (
										<tr key={p.id} className={styles.tr}>
											<td className={styles.td}>{p.id}</td>
											<td className={styles.td}>
												<strong>
													{p.firstName} {p.lastName}
												</strong>
											</td>
											<td className={styles.td}>{p.club?.name ?? "—"}</td>
											<td className={styles.td}>
												<input
													type="checkbox"
													className={styles.checkbox}
													checked={isAssigned}
													onChange={() => toggle(p.id)}
												/>
											</td>
											<td className={styles.td}>
												<input
													type="checkbox"
													className={styles.checkbox}
													checked={isPresent}
													disabled={!isAssigned}
													onChange={(e) => togglePresent(p.id, e.target.checked)}
												/>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</>
			)}
		</section>
	);
}

/* ─────────────────────────────────────────────
   Panel: Uchwały i Poprawki (z numeracją 01, 02…)
   ───────────────────────────────────────────── */

const RESOLUTION_STATUS_LABEL = {
	pending: "Oczekuje",
	accepted: "Przyjęta",
	rejected: "Odrzucona",
	withdrawn: "Wycofana",
	draft: "Robocza",
	submitted: "Złożona",
};

const RESOLUTION_STATUS_TONE = {
	pending: "warn",
	accepted: "ok",
	rejected: "bad",
	withdrawn: "neutral",
	draft: "neutral",
	submitted: "neutral",
};

const AMENDMENT_STATUS_LABEL = {
	pending: "Oczekuje",
	accepted: "Przyjęta",
	rejected: "Odrzucona",
	withdrawn: "Wycofana",
};

function formatDateTime(value) {
	if (!value) return "—";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return String(value);
	return date.toLocaleString("pl-PL", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function getResolutionKey(res) {
	return String(res?.slug ?? res?.id ?? "");
}

function getResolutionSessionId(res) {
	return res?.sessionId ?? res?.session_id ?? res?.session?.id ?? null;
}

function isAmendmentWithdrawn(amendment) {
	const status = String(amendment?.status ?? "").toLowerCase();
	return (
		status === "withdrawn" ||
		status === "wycofana" ||
		Boolean(amendment?.withdrawnAt ?? amendment?.withdrawn_at)
	);
}

function parseAmendmentChanges(raw) {
	if (Array.isArray(raw)) return raw;
	if (!raw) return [];
	if (typeof raw === "string") {
		try {
			const parsed = JSON.parse(raw);
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			return [];
		}
	}
	return [];
}

function sortAmendmentsChronologically(list) {
	return [...list].sort((a, b) => {
		const timeA = a?.createdAt ?? a?.created_at ?? "";
		const timeB = b?.createdAt ?? b?.created_at ?? "";
		const parsedA = timeA ? new Date(timeA).getTime() : NaN;
		const parsedB = timeB ? new Date(timeB).getTime() : NaN;

		if (!Number.isNaN(parsedA) && !Number.isNaN(parsedB) && parsedA !== parsedB) {
			return parsedA - parsedB;
		}
		if (String(timeA) !== String(timeB)) {
			return String(timeA).localeCompare(String(timeB));
		}
		return Number(a?.id ?? 0) - Number(b?.id ?? 0);
	});
}

function ResolutionsPanel() {
	const [sessions, setSessions] = useState([]);
	const [selectedSessionId, setSelectedSessionId] = useState("");
	const [resolutions, setResolutions] = useState([]);
	const [amendmentsByResKey, setAmendmentsByResKey] = useState({});
	const [expandedResKeys, setExpandedResKeys] = useState(() => new Set());
	const [expandedAmendmentIds, setExpandedAmendmentIds] = useState(() => new Set());
	const [search, setSearch] = useState("");
	const [sortBy, setSortBy] = useState("number");
	const [loadingSessions, setLoadingSessions] = useState(true);
	const [loadingResolutions, setLoadingResolutions] = useState(false);
	const [error, setError] = useState("");

	useEffect(() => {
		(async () => {
			setLoadingSessions(true);
			setError("");
			try {
				let data;
				try {
					data = await apiFetch("/coordination/sessions");
				} catch {
					data = await apiFetch("/sessions");
				}
				const list = Array.isArray(data)
					? data
					: (data?.sessions ?? data?.items ?? []);
				setSessions(list);
				if (list.length > 0) {
					setSelectedSessionId(String(list[0].id));
				}
			} catch (e) {
				setError(e.message);
			} finally {
				setLoadingSessions(false);
			}
		})();
	}, []);

	const fetchAmendmentsForResolution = async (resolution) => {
		const candidates = [resolution?.slug, resolution?.id].filter(
			(v) => v != null && String(v).trim() !== "",
		);
		for (const lookup of candidates) {
			try {
				const data = await apiFetch(
					`/resolutions/${encodeURIComponent(lookup)}/amendments`,
				);
				const list = Array.isArray(data)
					? data
					: (data?.amendments ?? data?.items ?? []);
				return sortAmendmentsChronologically(list);
			} catch {
				// próbujemy kolejny identyfikator
			}
		}
		return [];
	};

	useEffect(() => {
		if (!selectedSessionId) {
			setResolutions([]);
			setAmendmentsByResKey({});
			return;
		}

		let cancelled = false;
		(async () => {
			setLoadingResolutions(true);
			setError("");
			setExpandedResKeys(new Set());
			setExpandedAmendmentIds(new Set());
			try {
				let data;
				try {
					data = await apiFetch(
						`/coordination/sessions/${selectedSessionId}/resolutions`,
					);
				} catch {
					data = await apiFetch(
						`/resolutions?sessionId=${encodeURIComponent(selectedSessionId)}`,
					);
				}

				const rawList = Array.isArray(data)
					? data
					: (data?.resolutions ?? data?.items ?? []);

				const filtered = rawList.filter((r) => {
					const rSessionId = getResolutionSessionId(r);
					if (rSessionId == null) return true;
					return String(rSessionId) === String(selectedSessionId);
				});

				if (cancelled) return;
				setResolutions(filtered);

				const pairs = await Promise.all(
					filtered.map(async (r) => {
						const key = getResolutionKey(r);
						if (Array.isArray(r.amendments) && r.amendments.length > 0) {
							return [key, sortAmendmentsChronologically(r.amendments)];
						}
						const fetched = await fetchAmendmentsForResolution(r);
						return [key, fetched];
					}),
				);

				if (cancelled) return;
				const nextMap = {};
				for (const [k, list] of pairs) {
					nextMap[k] = list;
				}
				setAmendmentsByResKey(nextMap);
			} catch (e) {
				if (!cancelled) {
					setError(e.message);
					setResolutions([]);
				}
			} finally {
				if (!cancelled) setLoadingResolutions(false);
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [selectedSessionId]);

	// Numeracja uchwał w posiedzeniu: 01, 02, ... (najstarsza = 01)
	const sessionNumberByKey = useMemo(() => {
		const oldestFirst = [...resolutions].sort((a, b) => {
			const dateA = String(a?.createdAt ?? a?.created_at ?? "");
			const dateB = String(b?.createdAt ?? b?.created_at ?? "");
			return dateA.localeCompare(dateB) || Number(a?.id ?? 0) - Number(b?.id ?? 0);
		});

		const map = new Map();
		oldestFirst.forEach((r, idx) => {
			map.set(getResolutionKey(r), String(idx + 1).padStart(2, "0"));
		});
		return map;
	}, [resolutions]);

	const visibleResolutions = useMemo(() => {
		const q = search.trim().toLowerCase();
		const filtered = resolutions.filter((r) => {
			if (!q) return true;
			const key = getResolutionKey(r);
			const num = r.sessionNumber ?? sessionNumberByKey.get(key) ?? "";
			const authorName =
				r.author?.name ??
				r.authorName ??
				r.author_name ??
				(typeof r.author === "string" ? r.author : "");
			const hay = `${num} ${r.title ?? ""} ${authorName} ${r.club ?? r.party ?? ""}`.toLowerCase();
			return hay.includes(q);
		});

		return [...filtered].sort((a, b) => {
			const keyA = getResolutionKey(a);
			const keyB = getResolutionKey(b);
			const numA = Number(a.sessionNumber ?? sessionNumberByKey.get(keyA) ?? 0);
			const numB = Number(b.sessionNumber ?? sessionNumberByKey.get(keyB) ?? 0);
			const dateA = String(a?.createdAt ?? a?.created_at ?? "");
			const dateB = String(b?.createdAt ?? b?.created_at ?? "");
			const idDiff = Number(a?.id ?? 0) - Number(b?.id ?? 0);

			if (sortBy === "newest") {
				return dateB.localeCompare(dateA) || numB - numA || -idDiff;
			}
			if (sortBy === "oldest") {
				return dateA.localeCompare(dateB) || numA - numB || idDiff;
			}
			return numA - numB || dateA.localeCompare(dateB) || idDiff;
		});
	}, [resolutions, search, sortBy, sessionNumberByKey]);

	const toggleResolutionExpand = (key) => {
		setExpandedResKeys((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	};

	const toggleAmendmentExpand = (itemKey) => {
		setExpandedAmendmentIds((prev) => {
			const next = new Set(prev);
			if (next.has(itemKey)) next.delete(itemKey);
			else next.add(itemKey);
			return next;
		});
	};

	const selectedSession = useMemo(
		() =>
			sessions.find((s) => String(s.id) === String(selectedSessionId)) ?? null,
		[sessions, selectedSessionId],
	);

	return (
		<section className={styles.panel}>
			<div className={styles.controlsBar}>
				<div className={styles.controlsRow}>
					<label className={styles.field}>
						<span className={styles.label}>Posiedzenie</span>
						<select
							className={styles.select}
							value={selectedSessionId}
							disabled={loadingSessions}
							onChange={(e) => setSelectedSessionId(e.target.value)}
						>
							<option value="">— wybierz posiedzenie —</option>
							{sessions.map((s) => (
								<option key={s.id} value={s.id}>
									#{s.id} — {s.name} ({s.date ?? "brak daty"})
								</option>
							))}
						</select>
					</label>

					<label className={styles.field}>
						<span className={styles.label}>Sortowanie</span>
						<select
							className={styles.select}
							value={sortBy}
							onChange={(e) => setSortBy(e.target.value)}
						>
							<option value="number">Numer uchwały (01 → …)</option>
							<option value="newest">Najnowsze</option>
							<option value="oldest">Najstarsze</option>
						</select>
					</label>

					<label className={styles.fieldGrow}>
						<span className={styles.label}>Szukaj</span>
						<input
							type="search"
							className={styles.input}
							placeholder="Numer (np. 01), tytuł, autor, klub…"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
						/>
					</label>
				</div>
			</div>

			{error && <div className={styles.error}>{error}</div>}

			{loadingSessions || loadingResolutions ? (
				<p className={styles.muted}>Ładowanie uchwał…</p>
			) : !selectedSessionId ? (
				<div className={styles.empty}>
					<p className={styles.emptyTitle}>Wybierz posiedzenie</p>
					<p className={styles.emptyText}>
						Wybierz posiedzenie, aby zobaczyć uchwały i przypisane poprawki.
					</p>
				</div>
			) : visibleResolutions.length === 0 ? (
				<div className={styles.empty}>
					<p className={styles.emptyTitle}>Brak uchwał</p>
					<p className={styles.emptyText}>
						Brak uchwał spełniających kryteria dla wybranego posiedzenia
						{selectedSession ? ` (${selectedSession.name})` : ""}.
					</p>
				</div>
			) : (
				<div className={styles.resolutionsList}>
					{visibleResolutions.map((res) => {
						const key = getResolutionKey(res);
						const sessionNum =
							res.sessionNumber ?? sessionNumberByKey.get(key) ?? "—";
						const isExpanded = expandedResKeys.has(key);
						const amendmentsList = amendmentsByResKey[key] ?? [];
						const amendmentsCount = amendmentsList.length;
						const withdrawnCount =
							amendmentsList.filter(isAmendmentWithdrawn).length;
						const signaturesCount =
							res.signaturesCount ??
							res.signatures_count ??
							(Array.isArray(res.signedUsers)
								? res.signedUsers.length
								: (res.signatures ?? 0));
						const authorName =
							res.author?.name ??
							res.authorName ??
							res.author_name ??
							(typeof res.author === "string" ? res.author : "—");
						const createdAt =
							res.createdAt ?? res.created_at ?? res.date ?? null;
						const statusLabel =
							RESOLUTION_STATUS_LABEL[res.status] ?? res.status ?? "—";
						const statusTone = RESOLUTION_STATUS_TONE[res.status] ?? "neutral";

						return (
							<article
								key={key}
								className={`${styles.resolutionCard} ${styles[`resolutionCard--${statusTone}`] ?? ""
									}`}
							>
								<div className={styles.resolutionHead}>
									<div className={styles.resolutionMain}>
										<div className={styles.resolutionTopLine}>
											<span className={styles.itemNumber}>Nr {sessionNum}</span>
											<span
												className={`${styles.pill} ${styles[`pill--${statusTone}`]}`}
											>
												{statusLabel}
											</span>
										</div>

										<h3 className={styles.resolutionTitle}>
											{res.title || `Uchwała #${res.id}`}
										</h3>

										<div className={styles.resolutionMeta}>
											<span>
												<strong>Dodał:</strong> {authorName}
											</span>
											<span>· {formatDateTime(createdAt)}</span>
											<span>· {signaturesCount} podpisów</span>
											<span>
												· {amendmentsCount} poprawek
												{withdrawnCount > 0 ? ` (${withdrawnCount} wycof.)` : ""}
											</span>
										</div>
									</div>

									<button
										type="button"
										className={styles.btnGhost}
										onClick={() => toggleResolutionExpand(key)}
									>
										{isExpanded
											? "Zwiń poprawki"
											: `Poprawki (${amendmentsCount})`}
									</button>
								</div>

								{isExpanded && (
									<div className={styles.amendmentsBox}>
										{amendmentsList.length === 0 ? (
											<p className={styles.muted}>
												Brak poprawek do tej uchwały.
											</p>
										) : (
											<ul className={styles.amendmentsList}>
												{amendmentsList.map((amendment, index) => {
													const amendmentNumber = index + 1;
													const itemKey = `${key}__${amendment.id ?? amendmentNumber}`;
													const isOpen = expandedAmendmentIds.has(itemKey);
													const withdrawn = isAmendmentWithdrawn(amendment);
													const statusText = withdrawn
														? "Wycofana"
														: (AMENDMENT_STATUS_LABEL[amendment.status] ??
															amendment.status ??
															"—");
													const amendAuthor =
														amendment.author?.name ??
														amendment.authorName ??
														amendment.author_name ??
														(typeof amendment.author === "string"
															? amendment.author
															: "—");
													const amendDate =
														amendment.createdAt ??
														amendment.created_at ??
														null;
													const changes = parseAmendmentChanges(
														amendment.changes,
													);
													const withdrawnReason =
														amendment.withdrawnReason ??
														amendment.withdrawn_reason ??
														null;

													return (
														<li
															key={itemKey}
															className={`${styles.amendmentItem} ${withdrawn
																	? styles.amendmentWithdrawn
																	: styles.amendmentActive
																}`}
														>
															<div className={styles.amendmentTop}>
																<div className={styles.amendmentTopLeft}>
																	<strong className={styles.amendmentLabel}>
																		Poprawka {amendmentNumber}
																	</strong>
																	<span
																		className={`${styles.pill} ${withdrawn
																				? styles["pill--bad"]
																				: styles["pill--neutral"]
																			}`}
																	>
																		{statusText}
																	</span>
																	<span className={styles.amendmentMetaText}>
																		{amendAuthor}
																		{amendment.club ? ` · ${amendment.club}` : ""}
																		{amendDate
																			? ` · ${formatDateTime(amendDate)}`
																			: ""}
																	</span>
																</div>

																<button
																	type="button"
																	className={styles.btnMini}
																	onClick={() => toggleAmendmentExpand(itemKey)}
																>
																	{isOpen ? "Zwiń treść" : "Pokaż treść"}
																</button>
															</div>

															{withdrawn && (
																<div className={styles.withdrawnNotice}>
																	Wycofana
																	{withdrawnReason ? ` — ${withdrawnReason}` : ""}
																</div>
															)}

															{isOpen && (
																<div className={styles.amendmentBody}>
																	{amendment.content && (
																		<p className={styles.amendmentContent}>
																			{amendment.content}
																		</p>
																	)}
																	{changes.length > 0 && (
																		<div className={styles.changesList}>
																			{changes.map((ch, idx) => (
																				<div
																					key={ch.id ?? idx}
																					className={styles.changeRow}
																				>
																					{ch.before != null && (
																						<div className={styles.changeBefore}>
																							<strong>Było:</strong> {ch.before}
																						</div>
																					)}
																					{ch.after != null && (
																						<div className={styles.changeAfter}>
																							<strong>Jest:</strong> {ch.after}
																						</div>
																					)}
																				</div>
																			))}
																		</div>
																	)}
																	{!amendment.content &&
																		changes.length === 0 && (
																			<p className={styles.muted}>
																				Brak dodatkowej treści poprawki.
																			</p>
																		)}
																</div>
															)}
														</li>
													);
												})}
											</ul>
										)}
									</div>
								)}
							</article>
						);
					})}
				</div>
			)}
		</section>
	);
}