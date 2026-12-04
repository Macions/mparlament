import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import styles from "./LiveVoting.module.css";
import { useSocket } from "../../../socket/SocketProvider";

function formatDateTime(raw) {
	if (!raw) return "Brak daty";
	const ts = new Date(raw).getTime();
	if (Number.isNaN(ts)) return "Brak daty";
	return new Date(ts).toLocaleString("pl-PL", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function formatCountdown(remainingSec) {
	if (remainingSec <= 0) return "00:00:00";
	const hours = Math.floor(remainingSec / 3600);
	const minutes = Math.floor((remainingSec % 3600) / 60);
	const seconds = remainingSec % 60;
	return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function extractUserId(entry) {
	if (entry == null) return null;
	if (typeof entry === "string" || typeof entry === "number") {
		return String(entry);
	}
	const rawId =
		entry.id ??
		entry.userId ??
		entry.user_id ??
		entry.memberId ??
		entry.user?.id;
	return rawId != null ? String(rawId) : null;
}

function isEntryExcluded(entry, excludedIdSet) {
	if (!entry || typeof entry !== "object") {
		return entry != null && excludedIdSet.has(String(entry));
	}
	if (
		entry.isExcluded === true ||
		entry.is_excluded === true ||
		entry.excluded === true ||
		entry.status === "excluded" ||
		entry.vote === "excluded"
	) {
		return true;
	}
	const id = extractUserId(entry);
	return id != null && excludedIdSet.has(id);
}

function collectExcludedIds(votingObj) {
	const set = new Set();
	if (!votingObj || typeof votingObj !== "object") return set;

	const sources = [
		votingObj.excludedUsers,
		votingObj.excluded_users,
		votingObj.excludedMembers,
		votingObj.excluded_members,
		votingObj.excludedUserIds,
		votingObj.excluded_user_ids,
		votingObj.excludedIds,
		votingObj.excluded,
	];

	for (const src of sources) {
		if (!Array.isArray(src)) continue;
		for (const item of src) {
			const id = extractUserId(item);
			if (id != null) set.add(id);
		}
	}

	return set;
}

function mergeRosterWithExcluded(
	baseUsers = [],
	excludedSources = [],
	excludedIdSet = new Set(),
) {
	const map = new Map();

	for (const u of baseUsers) {
		if (!u) continue;
		const id = extractUserId(u);
		if (!id) continue;
		map.set(id, {
			...u,
			id: u.id ?? u.userId ?? id,
			name: u.name ?? u.fullName ?? u.user?.name ?? `Użytkownik ${id}`,
			excluded: isEntryExcluded(u, excludedIdSet),
		});
	}

	for (const src of excludedSources) {
		if (!Array.isArray(src)) continue;
		for (const item of src) {
			const id = extractUserId(item);
			if (!id) continue;
			const existing = map.get(id);
			if (existing) {
				map.set(id, { ...existing, excluded: true });
			} else if (typeof item === "object" && item !== null) {
				map.set(id, {
					...item,
					id: item.id ?? item.userId ?? id,
					name:
						item.name ?? item.fullName ?? item.user?.name ?? `Użytkownik ${id}`,
					excluded: true,
				});
			}
		}
	}

	return Array.from(map.values());
}

function Stat({ label, value, accent = false }) {
	return (
		<div className={`${styles.statBox} ${accent ? styles.statBoxAccent : ""}`}>
			<span className={styles.fieldLabel}>{label}</span>
			<span className={styles.statValue}>{value}</span>
		</div>
	);
}

function ProgressBar({ value }) {
	const safe = Math.max(0, Math.min(100, Number(value) || 0));
	return (
		<div
			className={styles.progressTrack}
			role="progressbar"
			aria-valuenow={safe}
			aria-valuemin={0}
			aria-valuemax={100}
		>
			<div className={styles.progressFill} style={{ width: `${safe}%` }} />
		</div>
	);
}

export default function LiveVoting() {
	const { id } = useParams();
	const navigate = useNavigate();
	const token = localStorage.getItem("token");
	const { socket, isConnected } = useSocket();

	const [voting, setVoting] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [isAdmin, setIsAdmin] = useState(false);
	const [userId, setUserId] = useState(null);
	const [now, setNow] = useState(Date.now());

	// Akcje zarządzania (zamknięcie / przedłużenie)
	const [finishing, setFinishing] = useState(false);
	const [extending, setExtending] = useState(false);
	const [extendOpen, setExtendOpen] = useState(false);
	const [extendMinutes, setExtendMinutes] = useState(10);

	// single
	const [votedCount, setVotedCount] = useState(0);
	const [totalEligible, setTotalEligible] = useState(0);
	const [eligibleUsers, setEligibleUsers] = useState([]);
	const [votedUsers, setVotedUsers] = useState([]);

	// batch – mapa: questionId -> { votedCount, totalEligible, turnout, voters }
	const [perQuestion, setPerQuestion] = useState({});

	const isBatch = voting?.votingMode === "batch";
	const questions = voting?.questions || [];

	const canManage = useMemo(() => {
		if (!voting) return false;
		if (isAdmin) return true;
		if (!userId) return false;
		return Array.isArray(voting.managers) && voting.managers.includes(userId);
	}, [voting, isAdmin, userId]);

	const endTs = voting?.endTime ? new Date(voting.endTime).getTime() : 0;
	const hasEndTs = Number.isFinite(endTs) && endTs > 0;
	const remainingSec = hasEndTs
		? Math.max(0, Math.floor((endTs - now) / 1000))
		: 0;
	const isLive =
		Boolean(voting) &&
		voting.status !== "finished" &&
		voting.status !== "closed" &&
		voting.status !== "archived" &&
		(!hasEndTs || now < endTs);

	const applyLivePayload = useCallback((data) => {
		if (!data || typeof data !== "object") return;

		if (typeof data.votedCount === "number") {
			setVotedCount(data.votedCount);
		}
		if (typeof data.totalEligible === "number") {
			setTotalEligible(data.totalEligible);
		}
		if (Array.isArray(data.eligibleUsers)) {
			setEligibleUsers(data.eligibleUsers);
		}
		if (Array.isArray(data.votedUsers)) {
			setVotedUsers(data.votedUsers);
		}

		setVoting((prev) =>
			prev
				? {
						...prev,
						status: data.status ?? prev.status,
						endTime: data.endTime ?? data.end_time ?? prev.endTime,
						votesFor: data.votesFor ?? prev.votesFor,
						votesAgainst: data.votesAgainst ?? prev.votesAgainst,
						abstained: data.abstained ?? prev.abstained,
						excludedUsers:
							data.excludedUsers ?? data.excluded_users ?? prev.excludedUsers,
						excludedMembers:
							data.excludedMembers ??
							data.excluded_members ??
							prev.excludedMembers,
						excludedUserIds:
							data.excludedUserIds ??
							data.excluded_user_ids ??
							prev.excludedUserIds,
					}
				: prev,
		);

		if (Array.isArray(data.votersPerQuestion)) {
			const map = {};
			for (const entry of data.votersPerQuestion) {
				map[entry.questionId] = {
					votedCount: entry.votedCount ?? 0,
					totalEligible: entry.totalEligible ?? 0,
					turnout: entry.turnout ?? 0,
					voters: entry.voters || [],
				};
			}
			setPerQuestion(map);
			return;
		}

		if (Array.isArray(data.resultsPerQuestion)) {
			const map = {};
			for (const r of data.resultsPerQuestion) {
				const total = data.totalEligible ?? 0;
				const count = r.totalVotes ?? 0;
				map[r.questionId] = {
					votedCount: count,
					totalEligible: total,
					turnout: total > 0 ? Math.round((count / total) * 100) : 0,
					voters: [],
				};
			}
			setPerQuestion(map);
		}
	}, []);

	// WebSocket – nasłuch voteUpdate:<id>
	useEffect(() => {
		if (!socket || !id) return;

		const handleVoteUpdate = (data) => {
			applyLivePayload(data);
		};

		socket.on(`voteUpdate:${id}`, handleVoteUpdate);
		return () => {
			socket.off(`voteUpdate:${id}`, handleVoteUpdate);
		};
	}, [socket, id, applyLivePayload]);

	// Uprawnienia użytkownika
	useEffect(() => {
		let cancelled = false;
		async function fetchUser() {
			if (!token) return;
			try {
				const response = await fetch("/api/auth/me", {
					headers: { Authorization: `Bearer ${token}` },
				});
				if (!response.ok) return;
				const userData = await response.json();
				if (cancelled) return;
				setUserId(userData.id);
				setIsAdmin(
					userData.role === "admin" ||
						userData.permissions?.includes("MANAGE_VOTINGS") === true,
				);
			} catch {
				// ignoruj błąd pobierania profilu
			}
		}
		fetchUser();
		return () => {
			cancelled = true;
		};
	}, [token]);

	// Początkowe pobranie głosowania
	useEffect(() => {
		let cancelled = false;

		async function fetchVoting() {
			if (!id) return;
			try {
				setLoading(true);
				setError("");
				const response = await fetch(`/api/votings/${id}`, {
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				});
				if (!response.ok) {
					const errData = await response.json().catch(() => ({}));
					throw new Error(errData.message || "Nie udało się pobrać głosowania");
				}
				const data = await response.json();
				if (cancelled) return;

				setVoting(data);
				setEligibleUsers(data.eligibleUsers || []);
				setVotedUsers(data.votedUsers || []);
				setTotalEligible(data.totalEligible || 0);
				setVotedCount(data.votedCount || 0);

				if (Array.isArray(data.votersPerQuestion)) {
					const map = {};
					for (const entry of data.votersPerQuestion) {
						map[entry.questionId] = {
							votedCount: entry.votedCount ?? 0,
							totalEligible: entry.totalEligible ?? 0,
							turnout: entry.turnout ?? 0,
							voters: entry.voters || [],
						};
					}
					setPerQuestion(map);
				}
			} catch (err) {
				if (!cancelled) setError(err.message);
			} finally {
				if (!cancelled) setLoading(false);
			}
		}

		fetchVoting();
		return () => {
			cancelled = true;
		};
	}, [id, token]);

	// Zegar co sekundę
	useEffect(() => {
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, []);

	// Polling rezerwowy gdy WebSocket nie działa
	useEffect(() => {
		if (isConnected || !isLive || !voting || !id) return;

		const interval = setInterval(async () => {
			try {
				const response = await fetch(`/api/votings/${id}`, {
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				});
				if (response.ok) {
					const data = await response.json();
					applyLivePayload(data);
				}
			} catch {
				// ignoruj chwilowe błędy sieci
			}
		}, 3000);

		return () => clearInterval(interval);
	}, [id, token, isLive, voting, isConnected, applyLivePayload]);

	// Zamknięcie głosowania
	const handleCloseVoting = async () => {
		if (!voting || finishing) return;
		if (!confirm("Czy na pewno chcesz zamknąć to głosowanie teraz?")) return;

		try {
			setFinishing(true);
			setError("");
			setNotice("");

			const res = await fetch(`/api/votings/${voting.id}/finish`, {
				method: "POST",
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się zamknąć głosowania");
			}

			setVoting((prev) =>
				prev
					? {
							...prev,
							status: data.status || "finished",
							endTime: data.endTime || new Date().toISOString(),
						}
					: prev,
			);
			setExtendOpen(false);
			setNotice("Głosowanie zostało zamknięte.");
		} catch (err) {
			setError(err.message);
		} finally {
			setFinishing(false);
		}
	};

	// Przedłużenie głosowania o podaną liczbę minut
	const handleExtendVoting = async (extraMinutes) => {
		if (!voting || extending) return;
		const minutes = Math.max(1, Number(extraMinutes) || 1);

		const currentNow = Date.now();
		const baseTs = endTs && endTs > currentNow ? endTs : currentNow;
		const nextEndIso = new Date(baseTs + minutes * 60000).toISOString();

		try {
			setExtending(true);
			setError("");
			setNotice("");

			const payload = JSON.stringify({
				endTime: nextEndIso,
			});
			const headers = {
				...(token ? { Authorization: `Bearer ${token}` } : {}),
				"Content-Type": "application/json",
			};

			let res = await fetch(`/api/votings/${voting.id}`, {
				method: "PATCH",
				headers,
				body: payload,
			});

			if (res.status === 404 || res.status === 405) {
				res = await fetch(`/api/votings/${voting.id}`, {
					method: "PUT",
					headers,
					body: payload,
				});
			}

			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się przedłużyć głosowania");
			}

			const refreshRes = await fetch(`/api/votings/${voting.id}`, {
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			});
			const refreshed = refreshRes.ok
				? await refreshRes.json().catch(() => null)
				: null;

			const updatedEnd =
				refreshed?.endTime ??
				refreshed?.end_time ??
				data?.voting?.endTime ??
				data?.voting?.end_time ??
				data?.endTime ??
				data?.end_time ??
				nextEndIso;

			setNow(Date.now());
			setVoting((prev) => {
				if (!prev) return prev;
				const nextObj =
					refreshed && typeof refreshed === "object" ? refreshed : prev;
				return {
					...nextObj,
					title: nextObj.title || prev.title,
					description: nextObj.description ?? prev.description,
					endTime: updatedEnd,
				};
			});
			setExtendOpen(false);
			setNotice(`Głosowanie zostało przedłużone o ${minutes} min.`);
		} catch (err) {
			setError(err.message);
		} finally {
			setExtending(false);
		}
	};

	const excludedIdSet = useMemo(() => collectExcludedIds(voting), [voting]);

	const singleRoster = useMemo(() => {
		return mergeRosterWithExcluded(
			eligibleUsers,
			[
				voting?.excludedUsers,
				voting?.excluded_users,
				voting?.excludedMembers,
				voting?.excluded_members,
			],
			excludedIdSet,
		);
	}, [eligibleUsers, voting, excludedIdSet]);

	const excludedCount = useMemo(
		() => singleRoster.filter((p) => p.excluded).length,
		[singleRoster],
	);

	const effectiveEligibleCount = useMemo(() => {
		if (singleRoster.length > 0) {
			return singleRoster.filter((p) => !p.excluded).length;
		}
		return Math.max(0, totalEligible - excludedIdSet.size);
	}, [singleRoster, totalEligible, excludedIdSet]);

	const effectiveVotedCount = useMemo(() => {
		if (votedUsers.length > 0) {
			return votedUsers.filter((v) => !isEntryExcluded(v, excludedIdSet))
				.length;
		}
		return votedCount;
	}, [votedUsers, votedCount, excludedIdSet]);

	const voterTurnout = useMemo(() => {
		if (effectiveEligibleCount <= 0) return 0;
		return Math.min(
			100,
			Math.round((effectiveVotedCount / effectiveEligibleCount) * 100),
		);
	}, [effectiveVotedCount, effectiveEligibleCount]);

	const batchAggregate = useMemo(() => {
		if (!isBatch) return null;
		const entries = Object.values(perQuestion);
		if (entries.length === 0) return null;

		let totalVotes = 0;
		let totalSlots = 0;

		for (const e of entries) {
			const voters = Array.isArray(e.voters) ? e.voters : [];
			if (voters.length > 0) {
				const activeVoters = voters.filter(
					(v) => !isEntryExcluded(v, excludedIdSet),
				);
				totalVotes += activeVoters.filter((v) => Boolean(v.vote)).length;
				totalSlots += activeVoters.length;
			} else {
				totalVotes += e.votedCount || 0;
				totalSlots += Math.max(0, (e.totalEligible || 0) - excludedIdSet.size);
			}
		}

		const qCount = questions.length || 1;
		return {
			totalVotes,
			totalSlots,
			avgEligible: Math.round(totalSlots / qCount),
			turnout: totalSlots > 0 ? Math.round((totalVotes / totalSlots) * 100) : 0,
		};
	}, [isBatch, perQuestion, questions.length, excludedIdSet]);

	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie podglądu na żywo…</p>
			</div>
		);
	}

	if (error && !voting) {
		return (
			<div className={styles.page}>
				<div className={styles.error} role="alert">
					{error}
				</div>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnPrimary}`}
					onClick={() => navigate("/glosowania")}
				>
					Wróć do głosowań
				</button>
			</div>
		);
	}

	if (!voting) {
		return (
			<div className={styles.page}>
				<div className={styles.error} role="alert">
					Nie znaleziono głosowania.
				</div>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>
						Parlament Młodych RP · Podgląd na żywo
					</p>
					<h1 className={styles.title}>{voting.title}</h1>
					{voting.description && (
						<p className={styles.desc}>{voting.description}</p>
					)}
				</div>

				<div className={styles.topbarSide}>
					<span
						className={`${styles.pill} ${isLive ? styles.pillWarn : styles.pillOk}`}
					>
						{isLive ? "Trwa" : "Zakończone"}
					</span>
					{isBatch && (
						<span className={`${styles.pill} ${styles.pillNeutral}`}>
							{questions.length} pytań
						</span>
					)}
					<span className={styles.connectionMeta}>
						<span
							className={`${styles.dot} ${isConnected ? styles.dotLive : styles.dotIdle}`}
						/>
						{isConnected ? "Na żywo" : "Odświeżanie"}
					</span>
				</div>
			</header>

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

			{canManage && isLive && (
				<section className={styles.section} aria-label="Sterowanie głosowaniem">
					<div className={styles.controlBar}>
						<div className={styles.controlActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								disabled={extending || finishing}
								onClick={() => setExtendOpen((prev) => !prev)}
							>
								{extendOpen ? "Ukryj przedłużanie" : "Przedłuż głosowanie"}
							</button>

							<button
								type="button"
								className={`${styles.btn} ${styles.btnDanger}`}
								disabled={finishing || extending}
								onClick={handleCloseVoting}
							>
								{finishing ? "Zamykanie…" : "Zamknij głosowanie"}
							</button>
						</div>

						{extendOpen && (
							<div className={styles.extendPanel}>
								<div className={styles.extendPresets}>
									{[5, 10, 15, 30].map((mins) => (
										<button
											key={mins}
											type="button"
											className={`${styles.btn} ${styles.btnGhost}`}
											disabled={extending}
											onClick={() => handleExtendVoting(mins)}
										>
											+{mins} min
										</button>
									))}
								</div>

								<form
									className={styles.extendCustom}
									onSubmit={(e) => {
										e.preventDefault();
										handleExtendVoting(extendMinutes);
									}}
								>
									<label className={styles.extendField}>
										<span className={styles.fieldLabel}>Własny czas (min)</span>
										<input
											type="number"
											min="1"
											max="1440"
											className={styles.inputSm}
											value={extendMinutes}
											onChange={(e) =>
												setExtendMinutes(
													Math.max(1, Number(e.target.value) || 1),
												)
											}
										/>
									</label>
									<button
										type="submit"
										className={`${styles.btn} ${styles.btnPrimary}`}
										disabled={extending}
									>
										{extending ? "Przedłużanie…" : "Przedłuż"}
									</button>
								</form>
							</div>
						)}
					</div>
				</section>
			)}

			<section className={styles.section} aria-label="Czas i frekwencja">
				<div className={styles.gridTop}>
					<article className={styles.card}>
						<div className={styles.cardHead}>
							<h2 className={styles.sectionTitle}>Pozostały czas</h2>
						</div>
						<div className={styles.timerValue}>
							{hasEndTs ? formatCountdown(remainingSec) : "—"}
						</div>
						<p className={styles.cardMeta}>
							Start: {formatDateTime(voting.startTime)} · Koniec:{" "}
							{formatDateTime(voting.endTime)}
						</p>
					</article>

					<article className={styles.card}>
						<div className={styles.cardHead}>
							<h2 className={styles.sectionTitle}>
								{isBatch ? "Statystyki zbiorcze" : "Statystyki głosowania"}
							</h2>
						</div>

						{!isBatch && (
							<>
								<div className={styles.statGrid}>
									<Stat label="Uprawnionych" value={effectiveEligibleCount} />
									<Stat
										label="Zagłosowało"
										value={effectiveVotedCount}
										accent
									/>
									<Stat
										label="Brak głosu"
										value={Math.max(
											0,
											effectiveEligibleCount - effectiveVotedCount,
										)}
									/>
									<Stat label="Frekwencja" value={`${voterTurnout}%`} />
								</div>
								<ProgressBar value={voterTurnout} />
							</>
						)}

						{isBatch && (
							<>
								<div className={styles.statGrid}>
									<Stat label="Pytań" value={questions.length} />
									<Stat
										label="Uprawnionych / pytanie"
										value={
											batchAggregate?.avgEligible ?? effectiveEligibleCount
										}
									/>
									<Stat
										label="Głosów razem"
										value={batchAggregate?.totalVotes ?? 0}
										accent
									/>
									<Stat
										label="Frekwencja"
										value={`${batchAggregate?.turnout ?? 0}%`}
									/>
								</div>
								<ProgressBar value={batchAggregate?.turnout ?? 0} />
							</>
						)}
					</article>
				</div>
			</section>

			{isAdmin && !isBatch && (
				<section className={styles.section} aria-label="Lista uprawnionych">
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionTitle}>Lista uprawnionych</h2>
						<span className={styles.countBadge}>
							{effectiveVotedCount} / {effectiveEligibleCount}
							{excludedCount > 0 ? ` · ${excludedCount} wykl.` : ""}
						</span>
					</div>

					<div className={styles.card}>
						{singleRoster.length === 0 ? (
							<p className={styles.emptyInline}>
								Brak listy uprawnionych do wyświetlenia.
							</p>
						) : (
							<ul className={styles.rosterList}>
								{singleRoster.map((person) => {
									const isExcluded = Boolean(person.excluded);
									const hasVoted =
										!isExcluded &&
										votedUsers.some((v) => String(v.id) === String(person.id));

									const rowModifier = isExcluded
										? styles.rosterExcluded || styles.rosterPending
										: hasVoted
											? styles.rosterVoted
											: styles.rosterPending;

									const pillModifier = isExcluded
										? styles.pillExcluded ||
											styles.pillBad ||
											styles.pillNeutral
										: hasVoted
											? styles.pillOk
											: styles.pillNeutral;

									const statusLabel = isExcluded
										? "Wykluczona"
										: hasVoted
											? "Zagłosował"
											: "Nie zagłosował";

									return (
										<li
											key={person.id}
											className={`${styles.rosterRow} ${rowModifier}`}
										>
											<span className={styles.rosterName}>{person.name}</span>
											<span className={`${styles.pill} ${pillModifier}`}>
												{statusLabel}
											</span>
										</li>
									);
								})}
							</ul>
						)}
					</div>
				</section>
			)}

			{isAdmin && isBatch && (
				<section className={styles.section} aria-label="Pytania w głosowaniu">
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionTitle}>Pytania</h2>
					</div>

					<div className={styles.batchList}>
						{questions.map((q, idx) => {
							const stats = perQuestion[q.id] || {
								votedCount: 0,
								totalEligible,
								turnout: 0,
								voters: [],
							};
							const voters = mergeRosterWithExcluded(
								stats.voters || [],
								[
									voting?.excludedUsers,
									voting?.excluded_users,
									voting?.excludedMembers,
									voting?.excluded_members,
								],
								excludedIdSet,
							);
							const activeQuestionVoters = voters.filter((v) => !v.excluded);
							const qEligibleCount =
								activeQuestionVoters.length > 0
									? activeQuestionVoters.length
									: Math.max(
											0,
											(stats.totalEligible ?? 0) - excludedIdSet.size,
										);
							const qVotedCount =
								activeQuestionVoters.length > 0
									? activeQuestionVoters.filter((v) => Boolean(v.vote)).length
									: (stats.votedCount ?? 0);
							const qTurnout =
								qEligibleCount > 0
									? Math.min(
											100,
											Math.round((qVotedCount / qEligibleCount) * 100),
										)
									: 0;

							return (
								<article key={q.id} className={styles.card}>
									<div className={styles.questionHead}>
										<span className={styles.questionIndex}>{idx + 1}.</span>
										<div className={styles.questionMain}>
											<h3 className={styles.questionTitle}>{q.text}</h3>
											{q.linkedItemType && q.linkedItemType !== "none" && (
												<span className={styles.questionLink}>
													{q.linkedItemType === "resolution"
														? "Uchwała"
														: "Poprawka"}{" "}
													#{q.linkedItemId}
												</span>
											)}
										</div>
									</div>

									<div className={styles.statGridCompact}>
										<Stat label="Zagłosowało" value={qVotedCount} accent />
										<Stat
											label="Brak głosu"
											value={Math.max(0, qEligibleCount - qVotedCount)}
										/>
										<Stat label="Frekwencja" value={`${qTurnout}%`} />
									</div>

									<ProgressBar value={qTurnout} />

									{voters.length > 0 && (
										<details className={styles.details}>
											<summary className={styles.detailsSummary}>
												<span>Lista głosujących</span>
												<span className={styles.countBadge}>
													{qVotedCount} / {qEligibleCount}
												</span>
											</summary>

											<ul className={styles.rosterList}>
												{voters.map((voter) => {
													const isExcluded = Boolean(voter.excluded);
													const voted = !isExcluded && Boolean(voter.vote);

													const rowModifier = isExcluded
														? styles.rosterExcluded || styles.rosterPending
														: voted
															? styles.rosterVoted
															: styles.rosterPending;

													const pillModifier = isExcluded
														? styles.pillExcluded ||
															styles.pillBad ||
															styles.pillNeutral
														: voted
															? styles.pillOk
															: styles.pillNeutral;

													const statusLabel = isExcluded
														? "Wykluczona"
														: voted
															? "Zagłosował"
															: "Brak głosu";

													return (
														<li
															key={voter.id}
															className={`${styles.rosterRow} ${rowModifier}`}
														>
															<span className={styles.rosterName}>
																{voter.name}
															</span>
															<span
																className={`${styles.pill} ${pillModifier}`}
															>
																{statusLabel}
															</span>
														</li>
													);
												})}
											</ul>
										</details>
									)}
								</article>
							);
						})}
					</div>
				</section>
			)}
		</div>
	);
}
