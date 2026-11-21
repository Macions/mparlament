import React, { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./attendance.module.css";

const STATUS_OPTIONS = [
	{ value: "present", label: "Obecny" },
	{ value: "late", label: "Spóźniony" },
	{ value: "excused", label: "Usprawiedliwiony" },
	{ value: "absent", label: "Nieobecny" },
];

const isOrganizingTeam = (clubName) =>
	String(clubName || "")
		.trim()
		.toLowerCase() === "zespół organizacyjny";

export default function Attendance() {
	const [sessions, setSessions] = useState([]);
	const [selectedSessionId, setSelectedSessionId] = useState("");
	const [rows, setRows] = useState([]);
	const [activeGroup, setActiveGroup] = useState("parliamentarians"); // "parliamentarians" | "organizing"
	const [searchQuery, setSearchQuery] = useState("");
	const [loadingSessions, setLoadingSessions] = useState(false);
	const [loadingAttendance, setLoadingAttendance] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [dirtyIds, setDirtyIds] = useState(() => new Set());

	const authHeaders = useMemo(() => {
		const extractToken = (val) => {
			if (!val) return null;
			try {
				const parsed = JSON.parse(val);
				if (typeof parsed === "string") return parsed.trim() || null;
				return (
					(typeof parsed?.token === "string" && parsed.token.trim()) ||
					(typeof parsed?.accessToken === "string" &&
						parsed.accessToken.trim()) ||
					null
				);
			} catch {
				return String(val).trim() || null;
			}
		};

		const token =
			extractToken(localStorage.getItem("token")) ||
			extractToken(localStorage.getItem("accessToken")) ||
			extractToken(localStorage.getItem("user"));

		return {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		};
	}, []);

	const loadSessions = useCallback(async () => {
		setLoadingSessions(true);
		setError("");
		try {
			const res = await fetch("/api/sessions", {
				headers: authHeaders,
			});

			if (res.status === 401) {
				throw new Error(
					"Sesja wygasła lub brak autoryzacji (401). Zaloguj się ponownie.",
				);
			}
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(
					data.message || `Błąd pobierania posiedzeń (${res.status}).`,
				);
			}

			const data = await res.json();
			const list = Array.isArray(data)
				? data
				: Array.isArray(data?.sessions)
					? data.sessions
					: [];

			setSessions(list);
			if (list.length > 0) {
				setSelectedSessionId((prev) => prev || String(list[0].id));
			}
		} catch (err) {
			setError(err.message || "Nie udało się pobrać listy posiedzeń.");
		} finally {
			setLoadingSessions(false);
		}
	}, [authHeaders]);

	const loadAttendance = useCallback(
		async (sessionId) => {
			if (!sessionId) {
				setRows([]);
				return;
			}

			setLoadingAttendance(true);
			setError("");
			setNotice("");
			try {
				const res = await fetch(
					`/api/attendance?sessionId=${encodeURIComponent(sessionId)}`,
					{
						headers: authHeaders,
					},
				);

				if (res.status === 401) {
					throw new Error(
						"Sesja wygasła lub brak autoryzacji (401). Zaloguj się ponownie.",
					);
				}
				if (res.status === 403) {
					throw new Error("Brak uprawnień administratora (403).");
				}
				if (!res.ok) {
					const data = await res.json().catch(() => ({}));
					throw new Error(
						data.message || `Błąd pobierania frekwencji (${res.status}).`,
					);
				}

				const data = await res.json();
				const incomingRows = Array.isArray(data?.rows) ? data.rows : [];
				setRows(incomingRows);
				setDirtyIds(new Set());
			} catch (err) {
				setError(err.message || "Nie udało się pobrać listy obecności.");
				setRows([]);
			} finally {
				setLoadingAttendance(false);
			}
		},
		[authHeaders],
	);

	useEffect(() => {
		loadSessions();
	}, [loadSessions]);

	useEffect(() => {
		if (selectedSessionId) {
			loadAttendance(selectedSessionId);
		}
	}, [selectedSessionId, loadAttendance]);

	const markDirty = (userId) => {
		setDirtyIds((prev) => {
			const next = new Set(prev);
			next.add(userId);
			return next;
		});
	};

	const handleStatusChange = (userId, nextStatus) => {
		setNotice("");
		setRows((prev) =>
			prev.map((row) =>
				row.userId === userId ? { ...row, status: nextStatus } : row,
			),
		);
		markDirty(userId);
	};

	const handleNoteChange = (userId, nextNote) => {
		setNotice("");
		setRows((prev) =>
			prev.map((row) =>
				row.userId === userId ? { ...row, note: nextNote } : row,
			),
		);
		markDirty(userId);
	};

	const groupCounts = useMemo(() => {
		const organizingCount = rows.filter((r) => isOrganizingTeam(r.club)).length;
		const parliamentariansCount = rows.length - organizingCount;
		return { parliamentariansCount, organizingCount };
	}, [rows]);

	const groupRows = useMemo(() => {
		return rows.filter((row) => {
			const isOrg = isOrganizingTeam(row.club);
			return activeGroup === "organizing" ? isOrg : !isOrg;
		});
	}, [rows, activeGroup]);

	const visibleRows = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return groupRows;
		return groupRows.filter((row) => {
			const nameMatch = String(row.name || "")
				.toLowerCase()
				.includes(q);
			const clubMatch = String(row.club || "")
				.toLowerCase()
				.includes(q);
			const noteMatch = String(row.note || "")
				.toLowerCase()
				.includes(q);
			return nameMatch || clubMatch || noteMatch;
		});
	}, [groupRows, searchQuery]);

	const handleBulkStatusForVisible = (status) => {
		if (visibleRows.length === 0) return;
		const targetIds = new Set(visibleRows.map((r) => r.userId));
		setNotice("");
		setRows((prev) =>
			prev.map((row) => (targetIds.has(row.userId) ? { ...row, status } : row)),
		);
		setDirtyIds((prev) => {
			const next = new Set(prev);
			targetIds.forEach((id) => next.add(id));
			return next;
		});
	};

	const stats = useMemo(() => {
		return groupRows.reduce(
			(acc, row) => {
				acc.total += 1;
				if (row.status === "present") acc.present += 1;
				else if (row.status === "late") acc.late += 1;
				else if (row.status === "excused") acc.excused += 1;
				else acc.absent += 1;
				return acc;
			},
			{ total: 0, present: 0, late: 0, excused: 0, absent: 0 },
		);
	}, [groupRows]);

	const handleSave = async (e) => {
		e.preventDefault();
		if (!selectedSessionId) return;

		setSaving(true);
		setError("");
		setNotice("");

		try {
			const payload = {
				sessionId: Number(selectedSessionId),
				records: rows.map((row) => ({
					userId: row.userId,
					status: row.status,
					note: row.note ?? "",
				})),
			};

			const res = await fetch("/api/attendance", {
				method: "PUT",
				headers: authHeaders,
				body: JSON.stringify(payload),
			});

			if (res.status === 401) {
				throw new Error(
					"Sesja wygasła lub brak autoryzacji (401). Zaloguj się ponownie.",
				);
			}
			if (res.status === 403) {
				throw new Error("Brak uprawnień administratora (403).");
			}
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(
					data.message || `Błąd zapisu frekwencji (${res.status}).`,
				);
			}

			setDirtyIds(new Set());
			setNotice("Zapisano zmiany we frekwencji dla wybranego posiedzenia.");
		} catch (err) {
			setError(err.message || "Nie udało się zapisać frekwencji.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className={styles.page}>
			<div className={styles.header}>
				<div>
					<p className={styles.eyebrow}>Panel administracyjny</p>
					<h1 className={styles.title}>Frekwencja</h1>
				</div>

				<button
					type="button"
					className={styles.btnPrimary}
					onClick={handleSave}
					disabled={
						saving ||
						loadingAttendance ||
						!selectedSessionId ||
						rows.length === 0
					}
				>
					{saving ? "Zapisywanie..." : "Zapisz frekwencję"}
				</button>
			</div>

			<div className={styles.tabs} role="tablist" aria-label="Grupa osób">
				<button
					type="button"
					role="tab"
					aria-selected={activeGroup === "parliamentarians"}
					className={
						activeGroup === "parliamentarians"
							? `${styles.tabBtn} ${styles.tabBtnActive}`
							: styles.tabBtn
					}
					onClick={() => setActiveGroup("parliamentarians")}
				>
					Parlamentarzyści ({groupCounts.parliamentariansCount})
				</button>

				<button
					type="button"
					role="tab"
					aria-selected={activeGroup === "organizing"}
					className={
						activeGroup === "organizing"
							? `${styles.tabBtn} ${styles.tabBtnActive}`
							: styles.tabBtn
					}
					onClick={() => setActiveGroup("organizing")}
				>
					Zespół Organizacyjny ({groupCounts.organizingCount})
				</button>
			</div>

			<div className={styles.toolbar}>
				<label className={styles.field} htmlFor="session-select">
					<span>Posiedzenie</span>
					<select
						id="session-select"
						className={styles.select}
						value={selectedSessionId}
						onChange={(e) => setSelectedSessionId(e.target.value)}
						disabled={loadingSessions || sessions.length === 0}
					>
						{sessions.length === 0 ? (
							<option value="">
								{loadingSessions ? "Ładowanie posiedzeń..." : "Brak posiedzeń"}
							</option>
						) : (
							sessions.map((s) => (
								<option key={s.id} value={String(s.id)}>
									{s.title || s.name || `Posiedzenie #${s.id}`}
									{s.date ? ` (${String(s.date).slice(0, 10)})` : ""}
								</option>
							))
						)}
					</select>
				</label>

				<label className={styles.field} htmlFor="attendance-search">
					<span>Szukaj</span>
					<input
						id="attendance-search"
						type="search"
						className={styles.input}
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder="Imię, nazwisko, klub lub uwaga..."
					/>
				</label>

				<button
					type="button"
					className={styles.btnGhost}
					onClick={() => loadAttendance(selectedSessionId)}
					disabled={loadingAttendance || !selectedSessionId}
				>
					Odśwież listę
				</button>

				<div className={styles.bulkActions}>
					<button
						type="button"
						className={styles.btnGhost}
						onClick={() => handleBulkStatusForVisible("present")}
						disabled={visibleRows.length === 0 || loadingAttendance}
					>
						Wszyscy obecni
					</button>
					<button
						type="button"
						className={styles.btnGhost}
						onClick={() => handleBulkStatusForVisible("absent")}
						disabled={visibleRows.length === 0 || loadingAttendance}
					>
						Wszyscy nieobecni
					</button>
				</div>
			</div>

			{error && (
				<div className={styles.error} role="alert">
					{error}
				</div>
			)}

			{notice && (
				<div className={styles.notice} role="status">
					{notice}
				</div>
			)}

			<div className={styles.summary}>
				<span>
					Łącznie w zakładce: <strong>{stats.total}</strong>
				</span>
				<span>
					Obecni: <strong>{stats.present}</strong>
				</span>
				<span>
					Spóźnieni: <strong>{stats.late}</strong>
				</span>
				<span>
					Usprawiedliwieni: <strong>{stats.excused}</strong>
				</span>
				<span>
					Nieobecni: <strong>{stats.absent}</strong>
				</span>
				{dirtyIds.size > 0 && (
					<span>
						Niezapisane zmiany: <strong>{dirtyIds.size}</strong>
					</span>
				)}
			</div>

			{loadingAttendance ? (
				<p className={styles.muted}>Ładowanie listy obecności...</p>
			) : visibleRows.length === 0 ? (
				<p className={styles.muted}>
					{activeGroup === "organizing"
						? "Brak osób przypisanych do klubu „Zespół Organizacyjny”."
						: "Brak parlamentarzystów spełniających kryteria."}
				</p>
			) : (
				<div className={styles.tableWrap}>
					<table className={styles.table}>
						<thead>
							<tr>
								<th>#</th>
								<th>Osoba</th>
								<th>Klub</th>
								<th>Status</th>
								<th>Uwagi</th>
							</tr>
						</thead>
						<tbody>
							{visibleRows.map((row, idx) => {
								const isDirty = dirtyIds.has(row.userId);
								return (
									<tr
										key={row.userId}
										className={isDirty ? styles.rowModified : undefined}
									>
										<td>{idx + 1}</td>
										<td>{row.name}</td>
										<td>{row.club || "—"}</td>
										<td>
											<select
												aria-label={`Status obecności: ${row.name}`}
												className={styles.statusSelect}
												value={row.status || "absent"}
												onChange={(e) =>
													handleStatusChange(row.userId, e.target.value)
												}
											>
												{STATUS_OPTIONS.map((opt) => (
													<option key={opt.value} value={opt.value}>
														{opt.label}
													</option>
												))}
											</select>
										</td>
										<td>
											<input
												type="text"
												aria-label={`Uwagi: ${row.name}`}
												className={styles.noteInput}
												value={row.note ?? ""}
												onChange={(e) =>
													handleNoteChange(row.userId, e.target.value)
												}
												placeholder="np. zwolnienie, spóźnienie..."
											/>
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			)}

			<div className={styles.footer}>
				<button
					type="button"
					className={styles.btnPrimary}
					onClick={handleSave}
					disabled={
						saving ||
						loadingAttendance ||
						!selectedSessionId ||
						rows.length === 0
					}
				>
					{saving ? "Zapisywanie..." : "Zapisz frekwencję"}
				</button>
			</div>
		</div>
	);
}
