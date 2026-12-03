import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import styles from "./VotingList.module.css";
import BackButton from "../../../components/PageBack";

/* ─── Helpers ─── */

function getVoteStartValue(vote) {
	return (
		vote?.startTime ??
		vote?.startDateTime ??
		vote?.startsAt ??
		vote?.start_time ??
		vote?.start_at ??
		null
	);
}

function getVoteEndValue(vote) {
	return (
		vote?.endTime ??
		vote?.endDateTime ??
		vote?.endsAt ??
		vote?.end_time ??
		vote?.end_at ??
		null
	);
}

function parseVoteTimestamp(raw) {
	if (raw == null || raw === "") return null;
	if (typeof raw === "number") {
		return Number.isFinite(raw) && raw > 0 ? raw : null;
	}
	const ts = new Date(raw).getTime();
	return Number.isNaN(ts) || ts <= 0 ? null : ts;
}

function formatVoteDate(raw) {
	const ts = parseVoteTimestamp(raw);
	if (!ts) return "Brak daty";
	return new Date(ts).toLocaleString("pl-PL", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function getVoteStatus(vote, now = Date.now()) {
	if (vote.status === "archived") return "archived";
	if (vote.status === "closed") return "finished";
	if (vote.status === "finished") return "finished";

	const start = parseVoteTimestamp(getVoteStartValue(vote));
	const end = parseVoteTimestamp(getVoteEndValue(vote));

	if (!start || !end) return "upcoming";
	if (now < start) return "upcoming";
	if (now >= start && now < end) return "active";
	return "finished";
}

function formatTime(seconds) {
	if (seconds <= 0) return "0s";
	const days = Math.floor(seconds / 86400);
	seconds %= 86400;
	const hours = Math.floor(seconds / 3600);
	seconds %= 3600;
	const minutes = Math.floor(seconds / 60);
	const remainingSeconds = seconds % 60;

	const parts = [];
	if (days > 0) parts.push(`${days} ${days === 1 ? "dzień" : "dni"}`);
	if (hours > 0) parts.push(`${hours} godz.`);
	if (minutes > 0) parts.push(`${minutes} min`);
	if (remainingSeconds > 0) parts.push(`${remainingSeconds}s`);
	return parts.join(" ") || "0s";
}

function pluralize(n, one, few, many) {
	if (n === 1) return one;
	const mod10 = n % 10;
	const mod100 = n % 100;
	if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
	return many;
}

function getResult(vote) {
	const forV = vote.votesFor ?? 0;
	const againstV = vote.votesAgainst ?? 0;
	if (forV > againstV) return "passed";
	if (forV < againstV) return "rejected";
	return "tie";
}

function getCategoryLabel(category) {
	const labels = {
		amendment: "Poprawka",
		committee: "Komisja",
		resolution: "Uchwała",
		law: "Ustawa",
		budget: "Budżet",
		other: "Inne",
	};
	return labels[category] || category || "Inne";
}

const STATUS_LABEL = {
	active: "Trwa",
	upcoming: "Oczekuje",
	finished: "Zakończone",
	archived: "Zarchiwizowane",
};

const STATUS_TONE = {
	active: "warn",
	upcoming: "neutral",
	finished: "ok",
	archived: "neutral",
};

function StatusPill({ status }) {
	const tone = STATUS_TONE[status] ?? "neutral";
	return (
		<span className={`${styles.pill} ${styles[`pill--${tone}`]}`}>
			{STATUS_LABEL[status] ?? status}
		</span>
	);
}

/* ─── Component ─── */

export default function Votings() {
	const [votes, setVotes] = useState([]);
	const [filter, setFilter] = useState("all");
	const [categoryFilter, setCategoryFilter] = useState("all");
	const [search, setSearch] = useState("");
	const [sortBy, setSortBy] = useState("newest");
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [isAdmin, setIsAdmin] = useState(false);
	const [userId, setUserId] = useState(null);
	const [user, setUser] = useState(null);
	const [now, setNow] = useState(Date.now());

	const [archivingId, setArchivingId] = useState(null);
	const [showArchiveModal, setShowArchiveModal] = useState(false);

	const [showActivateModal, setShowActivateModal] = useState(false);
	const [activatingId, setActivatingId] = useState(null);
	const [activationDuration, setActivationDuration] = useState(1);
	const [activationStartDelay, setActivationStartDelay] = useState(0);

	const [deletingId, setDeletingId] = useState(null);

	const token = localStorage.getItem("token");

	/* Tick co sekundę (dla odliczania) */
	useEffect(() => {
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, []);

	/* Pobierz usera raz */
	useEffect(() => {
		async function fetchMe() {
			if (!token) {
				setLoading(false);
				return;
			}
			try {
				const res = await fetch("/api/auth/me", {
					headers: { Authorization: `Bearer ${token}` },
				});
				if (!res.ok) {
					setLoading(false);
					return;
				}
				const data = await res.json();
				setUser(data);
				setUserId(data.id);
				setIsAdmin(
					data.role === "admin" ||
						data.permissions?.includes("MANAGE_VOTINGS") === true,
				);
			} catch {
				setLoading(false);
			}
		}
		fetchMe();
	}, [token]);

	/* Pobierz głosowania */
	const fetchVotings = useCallback(async () => {
		if (!token) return;
		try {
			let url = "/api/votings";
			if (!isAdmin && user?.id) {
				url = `/api/votings?userId=${user.id}&role=${user.role}`;
			}
			const res = await fetch(url, {
				headers: { Authorization: `Bearer ${token}` },
			});
			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się pobrać głosowań");
			}
			const list = Array.isArray(data) ? data : (data.votings ?? []);
			setVotes(list);
			setError("");
		} catch (err) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	}, [token, isAdmin, user]);

	useEffect(() => {
		if (!user && !isAdmin) return;
		fetchVotings();
	}, [fetchVotings, user, isAdmin]);

	/* Autorefresh co 5 s (poza modalami) */
	useEffect(() => {
		if (showArchiveModal || showActivateModal) return;
		if (!user && !isAdmin) return;
		const interval = setInterval(fetchVotings, 5000);
		return () => clearInterval(interval);
	}, [fetchVotings, showArchiveModal, showActivateModal, user, isAdmin]);

	const canManageVote = useCallback(
		(vote) => {
			if (isAdmin) return true;
			if (!userId) return false;
			return Array.isArray(vote.managers) && vote.managers.includes(userId);
		},
		[isAdmin, userId],
	);

	/* Akcje */
	const handleArchive = async (voteId) => {
		try {
			setNotice("");
			const res = await fetch(`/api/votings/${voteId}/archive`, {
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			});
			if (!res.ok) throw new Error("Nie udało się zarchiwizować głosowania");
			await fetchVotings();
			setShowArchiveModal(false);
			setArchivingId(null);
			setNotice("Głosowanie zostało zarchiwizowane.");
		} catch (err) {
			setError(err.message);
		}
	};

	const handleFinish = async (voteId) => {
		if (!confirm("Czy na pewno zakończyć to głosowanie przed czasem?")) return;
		try {
			setNotice("");
			const res = await fetch(`/api/votings/${voteId}/finish`, {
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			});
			if (!res.ok) throw new Error("Nie udało się zakończyć głosowania");
			await fetchVotings();
			setNotice("Głosowanie zostało zakończone.");
		} catch (err) {
			setError(err.message);
		}
	};

	const handleActivate = async (voteId) => {
		try {
			setNotice("");
			const startTime = new Date(Date.now() + activationStartDelay * 60000);
			const endTime = new Date(
				startTime.getTime() + activationDuration * 3600000,
			);
			const res = await fetch(`/api/votings/${voteId}/activate`, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					startTime: startTime.toISOString(),
					endTime: endTime.toISOString(),
					duration: activationDuration,
					delay: activationStartDelay,
				}),
			});
			if (!res.ok) throw new Error("Nie udało się aktywować głosowania");
			await fetchVotings();
			setShowActivateModal(false);
			setActivatingId(null);
			setNotice("Głosowanie zostało aktywowane.");
		} catch (err) {
			setError(err.message);
		}
	};

	const handleDelete = async (vote) => {
		const titleLabel = vote?.title ? `„${vote.title}”` : `#${vote?.id}`;
		if (
			!confirm(
				`Czy na pewno trwale usunąć głosowanie ${titleLabel}? Tej operacji nie można cofnąć.`,
			)
		) {
			return;
		}

		setDeletingId(vote.id);
		setError("");
		setNotice("");
		try {
			const res = await fetch(`/api/votings/${vote.id}`, {
				method: "DELETE",
				headers: { Authorization: `Bearer ${token}` },
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się usunąć głosowania");
			}
			setVotes((prev) => prev.filter((item) => item.id !== vote.id));
			setNotice("Głosowanie zostało usunięte.");
		} catch (err) {
			setError(err.message);
		} finally {
			setDeletingId(null);
		}
	};

	const statusCounts = useMemo(() => {
		const acc = {
			all: 0,
			active: 0,
			upcoming: 0,
			finished: 0,
			archived: 0,
		};
		votes.forEach((v) => {
			const st = getVoteStatus(v, now);
			if (st === "archived") {
				acc.archived += 1;
			} else {
				acc.all += 1;
				if (st in acc) acc[st] += 1;
			}
		});
		return acc;
	}, [votes, now]);

	const categories = useMemo(() => {
		const set = new Set();
		votes.forEach((v) => {
			if (v?.category) set.add(v.category);
		});
		return Array.from(set);
	}, [votes]);

	const filteredVotes = useMemo(() => {
		const q = search.trim().toLowerCase();

		const list = votes.filter((vote) => {
			const status = getVoteStatus(vote, now);
			if (filter === "archived") {
				if (status !== "archived") return false;
			} else if (filter === "all") {
				if (status === "archived") return false;
			} else if (status !== filter) {
				return false;
			}

			if (categoryFilter !== "all" && vote.category !== categoryFilter) {
				return false;
			}

			if (q) {
				const hay =
					`${vote.title ?? ""} ${vote.description ?? ""} ${getCategoryLabel(vote.category)}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}

			return true;
		});

		return [...list].sort((a, b) => {
			const startA = parseVoteTimestamp(getVoteStartValue(a)) ?? 0;
			const startB = parseVoteTimestamp(getVoteStartValue(b)) ?? 0;
			const idDiff = Number(a?.id ?? 0) - Number(b?.id ?? 0);

			switch (sortBy) {
				case "oldest":
					return startA - startB || idDiff;
				case "title":
					return (
						String(a?.title ?? "").localeCompare(
							String(b?.title ?? ""),
							"pl",
						) || idDiff
					);
				case "newest":
				default:
					return startB - startA || -idDiff;
			}
		});
	}, [votes, now, filter, categoryFilter, search, sortBy]);

	/* Render */
	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie głosowań…</p>
			</div>
		);
	}

	if (error && votes.length === 0) {
		return (
			<div className={styles.page}>
				<BackButton to="/panel" label="Panel" />
				<div className={styles.error} role="alert">
					{error}
				</div>
			</div>
		);
	}

	const countLabel = `${filteredVotes.length} ${pluralize(
		filteredVotes.length,
		"głosowanie",
		"głosowania",
		"głosowań",
	)}`;

	return (
		<>
			<div className={styles.page}>
				<header className={styles.topbar}>
					<div className={styles.topbarMain}>
						<p className={styles.eyebrow}>Parlament Młodych RP</p>
						<h1 className={styles.title}>Głosowania</h1>
					</div>
					<div className={styles.topbarSide}>
						<p className={styles.subtitle}>{countLabel}</p>
						{isAdmin && filter !== "archived" && (
							<Link
								to="/glosowania/nowe"
								className={`${styles.btn} ${styles.btnPrimary}`}
							>
								+ Nowe głosowanie
							</Link>
						)}
					</div>
				</header>

				<section className={styles.controls} aria-label="Filtry głosowań">
					<div className={styles.searchWrap}>
						<svg
							className={styles.searchIcon}
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.8"
							aria-hidden="true"
						>
							<circle cx="11" cy="11" r="7" />
							<path d="m20 20-3.5-3.5" />
						</svg>
						<input
							type="search"
							className={styles.search}
							placeholder="Szukaj po tytule, opisie lub kategorii…"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							aria-label="Szukaj głosowań"
						/>
					</div>

					<div className={styles.controlsRow}>
						<label className={styles.field}>
							<span className={styles.fieldLabel}>Kategoria</span>
							<select
								className={styles.select}
								value={categoryFilter}
								onChange={(e) => setCategoryFilter(e.target.value)}
							>
								<option value="all">Wszystkie</option>
								{categories.map((cat) => (
									<option key={cat} value={cat}>
										{getCategoryLabel(cat)}
									</option>
								))}
							</select>
						</label>

						<label className={styles.field}>
							<span className={styles.fieldLabel}>Sortuj</span>
							<select
								className={styles.select}
								value={sortBy}
								onChange={(e) => setSortBy(e.target.value)}
							>
								<option value="newest">Najnowsze</option>
								<option value="oldest">Najstarsze</option>
								<option value="title">Tytuł (A–Z)</option>
							</select>
						</label>
					</div>

					<nav className={styles.statusTabs} aria-label="Filtry statusu">
						{[
							{ key: "all", label: "Wszystkie" },
							{ key: "active", label: "Trwające" },
							{ key: "upcoming", label: "Oczekujące" },
							{ key: "finished", label: "Zakończone" },
							...(isAdmin
								? [{ key: "archived", label: "Zarchiwizowane" }]
								: []),
						].map((t) => (
							<button
								key={t.key}
								type="button"
								className={`${styles.statusTab} ${
									filter === t.key ? styles.statusTabActive : ""
								}`}
								aria-pressed={filter === t.key}
								onClick={() => setFilter(t.key)}
							>
								<span>{t.label}</span>
								<span className={styles.statusTabCount}>
									{statusCounts[t.key] ?? 0}
								</span>
							</button>
						))}
					</nav>
				</section>

				{error && (
					<div className={styles.error} role="alert">
						{error}
					</div>
				)}
				{notice && (
					<div className={styles.success} role="status">
						{notice}
					</div>
				)}

				{filteredVotes.length === 0 ? (
					<div className={styles.empty}>
						<p className={styles.emptyTitle}>Brak głosowań</p>
						<p className={styles.emptyText}>
							Nie znaleziono głosowań spełniających wybrane kryteria. Zmień
							filtry lub wyszukiwanie.
						</p>
					</div>
				) : (
					<ul className={styles.list}>
						{filteredVotes.map((vote) => {
							const status = getVoteStatus(vote, now);
							const startRaw = getVoteStartValue(vote);
							const endRaw = getVoteEndValue(vote);
							const end = parseVoteTimestamp(endRaw) ?? 0;
							const remainingSec = Math.max(0, Math.floor((end - now) / 1000));
							const result = status === "finished" ? getResult(vote) : null;
							const canManage = canManageVote(vote);
							const canEdit =
								canManage && (status === "active" || status === "upcoming");
							const canArchive = canManage && status === "finished";
							const canActivate = canManage && status === "upcoming";
							const canDelete = canManage;
							const isDeleting = deletingId === vote.id;

							return (
								<li
									key={vote.id}
									className={`${styles.item} ${
										styles[`item--${status}`] ?? ""
									}`}
								>
									<div className={styles.itemMain}>
										<div className={styles.itemMeta}>
											<span className={styles.itemCategory}>
												{getCategoryLabel(vote.category)}
											</span>
											{vote.votingMode === "batch" && (
												<span className={styles.itemMetaPart}>
													{vote.questions?.length || 0} pytań
												</span>
											)}
										</div>

										<h2 className={styles.itemTitle}>{vote.title}</h2>

										{vote.description && (
											<p className={styles.itemDesc}>{vote.description}</p>
										)}

										<p className={styles.itemDates}>
											<span>Start: {formatVoteDate(startRaw)}</span>
											<span>· Koniec: {formatVoteDate(endRaw)}</span>
										</p>

										{status === "active" && (
											<p className={styles.itemLive}>
												<strong>Trwa</strong> — koniec za{" "}
												{formatTime(remainingSec)}
												{vote.hasVoted ? " · Twój głos oddany" : ""}
											</p>
										)}

										{status === "finished" && vote.votingMode !== "batch" && (
											<p className={styles.itemResult}>
												{result === "passed"
													? "Głosowanie przyjęte"
													: result === "rejected"
														? "Głosowanie odrzucone"
														: "Remis"}
											</p>
										)}
									</div>

									<div className={styles.itemSide}>
										<StatusPill status={status} />

										<div className={styles.itemActions}>
											{status === "active" && !vote.hasVoted && (
												<Link
													to={`/glosowanie/${vote.id}`}
													className={`${styles.btn} ${styles.btnPrimary}`}
												>
													Weź udział
												</Link>
											)}

											{status === "upcoming" && canActivate && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnPrimary}`}
													onClick={() => {
														setActivatingId(vote.id);
														setActivationDuration(1);
														setActivationStartDelay(0);
														setShowActivateModal(true);
													}}
												>
													Aktywuj
												</button>
											)}

											{status === "active" && canManage && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => handleFinish(vote.id)}
												>
													Zakończ
												</button>
											)}

											{status === "finished" && canArchive && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => {
														setArchivingId(vote.id);
														setShowArchiveModal(true);
													}}
												>
													Archiwizuj
												</button>
											)}

											<Link
												to={`/glosowanie/${vote.id}/szczegoly`}
												className={`${styles.btn} ${styles.btnGhost}`}
											>
												Szczegóły
											</Link>

											{canEdit && (
												<Link
													to={`/glosowanie/${vote.id}/edytuj`}
													className={`${styles.btn} ${styles.btnGhost}`}
												>
													Edytuj
												</Link>
											)}

											{canDelete && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnDanger}`}
													disabled={isDeleting}
													onClick={() => handleDelete(vote)}
												>
													{isDeleting ? "Usuwanie…" : "Usuń"}
												</button>
											)}
										</div>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</div>

			{showArchiveModal && (
				<div
					className={styles.modalOverlay}
					onClick={() => setShowArchiveModal(false)}
				>
					<div className={styles.modal} onClick={(e) => e.stopPropagation()}>
						<h2 className={styles.modalTitle}>Archiwizacja głosowania</h2>
						<p className={styles.modalText}>
							Po archiwizacji głosowanie będzie widoczne tylko w zakładce
							„Zarchiwizowane”.
						</p>
						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() => setShowArchiveModal(false)}
							>
								Anuluj
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={() => handleArchive(archivingId)}
							>
								Archiwizuj
							</button>
						</div>
					</div>
				</div>
			)}

			{showActivateModal && (
				<div
					className={styles.modalOverlay}
					onClick={() => setShowActivateModal(false)}
				>
					<div className={styles.modal} onClick={(e) => e.stopPropagation()}>
						<h2 className={styles.modalTitle}>Aktywacja głosowania</h2>

						<div className={styles.fields}>
							<label className={styles.field}>
								<span className={styles.fieldLabel}>
									Czas trwania (godziny)
								</span>
								<input
									type="number"
									min="0.5"
									max="72"
									step="0.5"
									value={activationDuration}
									onChange={(e) =>
										setActivationDuration(parseFloat(e.target.value) || 1)
									}
									className={styles.input}
								/>
							</label>
							<label className={styles.field}>
								<span className={styles.fieldLabel}>
									Opóźnienie startu (minuty)
								</span>
								<input
									type="number"
									min="0"
									max="60"
									step="1"
									value={activationStartDelay}
									onChange={(e) =>
										setActivationStartDelay(parseInt(e.target.value, 10) || 0)
									}
									className={styles.input}
								/>
							</label>
						</div>

						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() => setShowActivateModal(false)}
							>
								Anuluj
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={() => handleActivate(activatingId)}
							>
								Aktywuj
							</button>
						</div>
					</div>
				</div>
			)}
		</>
	);
}
