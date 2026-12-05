import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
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

function toNumberOrNull(val) {
	if (val == null || val === "") return null;
	const num = Number(val);
	return Number.isFinite(num) ? num : null;
}

function normalizeChoice(rawVote) {
	if (rawVote == null) return null;
	const val =
		typeof rawVote === "object"
			? (rawVote.vote ?? rawVote.choice ?? rawVote.answer ?? rawVote.value)
			: rawVote;
	if (val == null) return null;
	const s = String(val).trim().toLowerCase();
	if (["for", "yes", "za", "tak", "approve", "approved"].includes(s)) {
		return "for";
	}
	if (["against", "no", "przeciw", "nie", "reject", "rejected"].includes(s)) {
		return "against";
	}
	if (
		[
			"abstain",
			"abstained",
			"wstrzymanie",
			"wstrzymany",
			"wstrzymana",
			"wstrzymalo",
			"wstrzymało",
		].includes(s)
	) {
		return "abstain";
	}
	return null;
}

function extractVoteCounts(source, excludedIdSet = new Set()) {
	if (!source || typeof source !== "object") {
		return { votesFor: null, votesAgainst: null, abstained: null };
	}

	let votesFor =
		toNumberOrNull(source.votesFor) ??
		toNumberOrNull(source.votes_for) ??
		toNumberOrNull(source.forCount) ??
		toNumberOrNull(source.for_count) ??
		toNumberOrNull(source.for) ??
		null;

	let votesAgainst =
		toNumberOrNull(source.votesAgainst) ??
		toNumberOrNull(source.votes_against) ??
		toNumberOrNull(source.againstCount) ??
		toNumberOrNull(source.against_count) ??
		toNumberOrNull(source.against) ??
		null;

	let abstained =
		toNumberOrNull(source.abstained) ??
		toNumberOrNull(source.votesAbstain) ??
		toNumberOrNull(source.votes_abstain) ??
		toNumberOrNull(source.abstainCount) ??
		toNumberOrNull(source.abstain_count) ??
		toNumberOrNull(source.abstain) ??
		null;

	if (
		votesFor == null &&
		votesAgainst == null &&
		abstained == null &&
		Array.isArray(source.voters) &&
		source.voters.length > 0
	) {
		let f = 0;
		let a = 0;
		let ab = 0;
		let foundAnyChoice = false;

		for (const voter of source.voters) {
			if (isEntryExcluded(voter, excludedIdSet)) continue;
			const ch = normalizeChoice(voter);
			if (ch === "for") {
				f += 1;
				foundAnyChoice = true;
			} else if (ch === "against") {
				a += 1;
				foundAnyChoice = true;
			} else if (ch === "abstain") {
				ab += 1;
				foundAnyChoice = true;
			}
		}

		if (foundAnyChoice) {
			votesFor = f;
			votesAgainst = a;
			abstained = ab;
		}
	}

	return { votesFor, votesAgainst, abstained };
}

function evaluateOutcome(votesFor, votesAgainst, abstained = 0) {
	const hasFor = typeof votesFor === "number";
	const hasAgainst = typeof votesAgainst === "number";
	const hasAbstain = typeof abstained === "number";

	if (!hasFor && !hasAgainst && !hasAbstain) {
		return {
			code: "unknown",
			verdict: "BRAK ROZBICIA GŁOSÓW",
			summary:
				"API nie zwróciło jeszcze szczegółowego podziału na głosy ZA / PRZECIW / WSTRZYMANIE.",
			tone: "neutral",
		};
	}

	const f = votesFor ?? 0;
	const a = votesAgainst ?? 0;
	const ab = abstained ?? 0;

	if (f === 0 && a === 0 && ab === 0) {
		return {
			code: "no_votes",
			verdict: "NIE PRZESZŁO · BRAK GŁOSÓW",
			summary: "Nie oddano żadnych głosów (0 za / 0 przeciw / 0 wstrzymujących).",
			tone: "bad",
		};
	}

	if (f > a) {
		return {
			code: "passed",
			verdict: "PRZESZŁO",
			summary: `Więcej głosów ZA (${f}) niż PRZECIW (${a}).`,
			tone: "ok",
		};
	}

	if (a > f) {
		return {
			code: "rejected",
			verdict: "NIE PRZESZŁO",
			summary: `Więcej głosów PRZECIW (${a}) niż ZA (${f}).`,
			tone: "bad",
		};
	}

	return {
		code: "tie",
		verdict: "REMIS",
		summary: `Równa liczba głosów ZA (${f}) i PRZECIW (${a}).`,
		tone: "warn",
	};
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

	// batch – mapa: questionId -> { votedCount, totalEligible, turnout, voters, votesFor, votesAgainst, abstained }
	const [perQuestion, setPerQuestion] = useState({});

	const wasLiveRef = useRef(null);

	const isBatch = voting?.votingMode === "batch";
	const questions = voting?.questions || [];

	const canManage = useMemo(() => {
		if (!voting) return false;
		if (isAdmin) return true;
		if (!userId) return false;
		return Array.isArray(voting.managers) && voting.managers.includes(userId);
	}, [voting, isAdmin, userId]);

	const isClosedByStatus =
		voting?.status === "finished" ||
		voting?.status === "closed" ||
		voting?.status === "archived";

	const endTs = voting?.endTime ? new Date(voting.endTime).getTime() : 0;
	const hasEndTs = Number.isFinite(endTs) && endTs > 0;
	const isLive =
		Boolean(voting) && !isClosedByStatus && (!hasEndTs || now < endTs);
	const remainingSec = isLive && hasEndTs
		? Math.max(0, Math.floor((endTs - now) / 1000))
		: 0;

	const applyLivePayload = useCallback((data) => {
		if (!data || typeof data !== "object") return;

		const payloadObj =
			data.voting && typeof data.voting === "object" ? data.voting : data;
		const excludedSet = collectExcludedIds(payloadObj);

		const counts = extractVoteCounts(payloadObj, excludedSet);
		const fallbackCounts =
			counts.votesFor == null &&
				counts.votesAgainst == null &&
				counts.abstained == null
				? extractVoteCounts(data, excludedSet)
				: counts;

		if (typeof payloadObj.votedCount === "number") {
			setVotedCount(payloadObj.votedCount);
		} else if (typeof data.votedCount === "number") {
			setVotedCount(data.votedCount);
		}

		if (typeof payloadObj.totalEligible === "number") {
			setTotalEligible(payloadObj.totalEligible);
		} else if (typeof data.totalEligible === "number") {
			setTotalEligible(data.totalEligible);
		}

		if (Array.isArray(payloadObj.eligibleUsers)) {
			setEligibleUsers(payloadObj.eligibleUsers);
		} else if (Array.isArray(data.eligibleUsers)) {
			setEligibleUsers(data.eligibleUsers);
		}

		if (Array.isArray(payloadObj.votedUsers)) {
			setVotedUsers(payloadObj.votedUsers);
		} else if (Array.isArray(data.votedUsers)) {
			setVotedUsers(data.votedUsers);
		}

		setVoting((prev) =>
			prev
				? {
					...prev,
					status: payloadObj.status ?? data.status ?? prev.status,
					endTime:
						payloadObj.endTime ??
						payloadObj.end_time ??
						data.endTime ??
						prev.endTime,
					votesFor: fallbackCounts.votesFor ?? prev.votesFor,
					votesAgainst: fallbackCounts.votesAgainst ?? prev.votesAgainst,
					abstained: fallbackCounts.abstained ?? prev.abstained,
					excludedUsers:
						payloadObj.excludedUsers ??
						payloadObj.excluded_users ??
						prev.excludedUsers,
					excludedMembers:
						payloadObj.excludedMembers ??
						payloadObj.excluded_members ??
						prev.excludedMembers,
					excludedUserIds:
						payloadObj.excludedUserIds ??
						payloadObj.excluded_user_ids ??
						prev.excludedUserIds,
				}
				: prev,
		);

		const votersList = payloadObj.votersPerQuestion ?? data.votersPerQuestion;
		if (Array.isArray(votersList)) {
			const map = {};
			for (const entry of votersList) {
				const qCounts = extractVoteCounts(entry, excludedSet);
				map[entry.questionId] = {
					votedCount: entry.votedCount ?? 0,
					totalEligible: entry.totalEligible ?? 0,
					turnout: entry.turnout ?? 0,
					voters: entry.voters || [],
					votesFor: qCounts.votesFor,
					votesAgainst: qCounts.votesAgainst,
					abstained: qCounts.abstained,
				};
			}
			setPerQuestion(map);
			return;
		}

		const resultsList = payloadObj.resultsPerQuestion ?? data.resultsPerQuestion;
		if (Array.isArray(resultsList)) {
			const map = {};
			for (const r of resultsList) {
				const total = payloadObj.totalEligible ?? data.totalEligible ?? 0;
				const count = r.totalVotes ?? 0;
				const qCounts = extractVoteCounts(r, excludedSet);
				map[r.questionId] = {
					votedCount: count,
					totalEligible: total,
					turnout: total > 0 ? Math.round((count / total) * 100) : 0,
					voters: [],
					votesFor: qCounts.votesFor,
					votesAgainst: qCounts.votesAgainst,
					abstained: qCounts.abstained,
				};
			}
			setPerQuestion(map);
		}
	}, []);

	const refreshVotingSnapshot = useCallback(async () => {
		if (!id) return null;
		try {
			const response = await fetch(
				`/api/votings/${encodeURIComponent(id)}?_t=${Date.now()}`,
				{
					cache: "no-store",
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				},
			);
			if (!response.ok) return null;
			const data = await response.json();
			applyLivePayload(data);
			return data;
		} catch {
			return null;
		}
	}, [id, token, applyLivePayload]);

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
				const response = await fetch(
					`/api/votings/${encodeURIComponent(id)}?_t=${Date.now()}`,
					{
						cache: "no-store",
						headers: token ? { Authorization: `Bearer ${token}` } : {},
					},
				);
				if (!response.ok) {
					const errData = await response.json().catch(() => ({}));
					throw new Error(errData.message || "Nie udało się pobrać głosowania");
				}
				const data = await response.json();
				if (cancelled) return;

				const excludedSet = collectExcludedIds(data);
				const topCounts = extractVoteCounts(data, excludedSet);

				setVoting({
					...data,
					votesFor: topCounts.votesFor ?? data.votesFor,
					votesAgainst: topCounts.votesAgainst ?? data.votesAgainst,
					abstained: topCounts.abstained ?? data.abstained,
				});
				setEligibleUsers(data.eligibleUsers || []);
				setVotedUsers(data.votedUsers || []);
				setTotalEligible(data.totalEligible || 0);
				setVotedCount(data.votedCount || 0);

				if (Array.isArray(data.votersPerQuestion)) {
					const map = {};
					for (const entry of data.votersPerQuestion) {
						const qCounts = extractVoteCounts(entry, excludedSet);
						map[entry.questionId] = {
							votedCount: entry.votedCount ?? 0,
							totalEligible: entry.totalEligible ?? 0,
							turnout: entry.turnout ?? 0,
							voters: entry.voters || [],
							votesFor: qCounts.votesFor,
							votesAgainst: qCounts.votesAgainst,
							abstained: qCounts.abstained,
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

	// Zegar co sekundę — zatrzymuje się po zakończeniu głosowania
	useEffect(() => {
		if (!isLive) return;
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, [isLive]);

	// Gdy głosowanie właśnie się zakończyło (czas minął lub status zmienił się na finished), dociągnij świeże wyniki
	useEffect(() => {
		if (!voting) return;
		if (wasLiveRef.current === true && !isLive) {
			refreshVotingSnapshot();
		}
		wasLiveRef.current = isLive;
	}, [voting, isLive, refreshVotingSnapshot]);

	// Polling rezerwowy gdy WebSocket nie działa
	useEffect(() => {
		if (isConnected || !isLive || !voting || !id) return;

		const interval = setInterval(() => {
			refreshVotingSnapshot();
		}, 3000);

		return () => clearInterval(interval);
	}, [id, isLive, voting, isConnected, refreshVotingSnapshot]);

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

			const closedAt = Date.now();
			setNow(closedAt);
			setVoting((prev) =>
				prev
					? {
						...prev,
						status: data.status || "finished",
						endTime: data.endTime || new Date(closedAt).toISOString(),
					}
					: prev,
			);
			setExtendOpen(false);
			setNotice("Głosowanie zostało zamknięte.");
			await refreshVotingSnapshot();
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

	const singleOutcome = useMemo(() => {
		const counts = extractVoteCounts(voting, excludedIdSet);
		return {
			...counts,
			...evaluateOutcome(counts.votesFor, counts.votesAgainst, counts.abstained),
		};
	}, [voting, excludedIdSet]);

	const batchOutcomeSummary = useMemo(() => {
		if (!isBatch) return null;
		let passedCount = 0;
		let rejectedCount = 0;
		let tieCount = 0;
		let unknownCount = 0;
		let sumFor = 0;
		let sumAgainst = 0;
		let sumAbstain = 0;
		let hasAnyCounts = false;

		for (const q of questions) {
			const stats = perQuestion[q.id];
			const counts = extractVoteCounts(stats, excludedIdSet);
			const out = evaluateOutcome(
				counts.votesFor,
				counts.votesAgainst,
				counts.abstained,
			);
			if (out.code === "passed") passedCount += 1;
			else if (out.code === "rejected" || out.code === "no_votes")
				rejectedCount += 1;
			else if (out.code === "tie") tieCount += 1;
			else unknownCount += 1;

			if (
				typeof counts.votesFor === "number" ||
				typeof counts.votesAgainst === "number" ||
				typeof counts.abstained === "number"
			) {
				hasAnyCounts = true;
				sumFor += counts.votesFor ?? 0;
				sumAgainst += counts.votesAgainst ?? 0;
				sumAbstain += counts.abstained ?? 0;
			}
		}

		let verdict = "WYNIKI PAKIETU";
		let tone = "neutral";
		if (unknownCount === questions.length && questions.length > 0) {
			verdict = "BRAK ROZBICIA GŁOSÓW";
			tone = "neutral";
		} else if (
			passedCount > 0 &&
			rejectedCount === 0 &&
			tieCount === 0 &&
			unknownCount === 0
		) {
			verdict = "WSZYSTKIE PRZESZŁY";
			tone = "ok";
		} else if (
			rejectedCount > 0 &&
			passedCount === 0 &&
			tieCount === 0 &&
			unknownCount === 0
		) {
			verdict = "ŻADNE NIE PRZESZŁO";
			tone = "bad";
		} else if (tieCount > 0 && passedCount === 0 && rejectedCount === 0) {
			verdict = "REMIS";
			tone = "warn";
		} else if (passedCount > 0 || rejectedCount > 0 || tieCount > 0) {
			verdict = `PRZESZŁO: ${passedCount} · NIE PRZESZŁO: ${rejectedCount}${tieCount > 0 ? ` · REMIS: ${tieCount}` : ""}`;
			tone =
				passedCount > rejectedCount
					? "ok"
					: rejectedCount > passedCount
						? "bad"
						: "warn";
		}

		return {
			verdict,
			tone,
			passedCount,
			rejectedCount,
			tieCount,
			unknownCount,
			hasAnyCounts,
			sumFor,
			sumAgainst,
			sumAbstain,
		};
	}, [isBatch, questions, perQuestion, excludedIdSet]);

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

	const getPillClassForTone = (tone) =>
		tone === "ok"
			? styles.pillOk
			: tone === "bad"
				? styles.pillBad || styles.pillWarn
				: tone === "warn"
					? styles.pillWarn
					: styles.pillNeutral;

	const getCardClassForTone = (tone) =>
		tone === "ok"
			? styles.resultCardOk || ""
			: tone === "bad"
				? styles.resultCardBad || ""
				: tone === "warn"
					? styles.resultCardWarn || ""
					: styles.resultCardNeutral || "";

	const outcomePillClass = getPillClassForTone(singleOutcome.tone);
	const outcomeCardClass = getCardClassForTone(singleOutcome.tone);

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
					{!isLive && !isBatch && (
						<span className={`${styles.pill} ${outcomePillClass}`}>
							{singleOutcome.verdict}
						</span>
					)}
					{!isLive && isBatch && batchOutcomeSummary && (
						<span
							className={`${styles.pill} ${getPillClassForTone(batchOutcomeSummary.tone)}`}
						>
							{batchOutcomeSummary.verdict}
						</span>
					)}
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

			{!isLive && !isBatch && (
				<section className={styles.section} aria-label="Wynik głosowania">
					<div className={`${styles.card} ${outcomeCardClass}`}>
						<div className={styles.cardHead}>
							<h2 className={styles.sectionTitle}>Wynik głosowania</h2>
							<span className={`${styles.pill} ${outcomePillClass}`}>
								{singleOutcome.verdict}
							</span>
						</div>

						<p className={styles.cardMeta}>{singleOutcome.summary}</p>

						<div className={styles.statGrid}>
							<Stat label="Za" value={singleOutcome.votesFor ?? 0} accent />
							<Stat label="Przeciw" value={singleOutcome.votesAgainst ?? 0} />
							<Stat label="Wstrzymało się" value={singleOutcome.abstained ?? 0} />
							<Stat label="Frekwencja" value={`${voterTurnout}%`} />
						</div>
					</div>
				</section>
			)}

			{!isLive && isBatch && batchOutcomeSummary && (
				<section
					className={styles.section}
					aria-label="Wyniki głosowania pakietowego"
				>
					<div
						className={`${styles.card} ${getCardClassForTone(batchOutcomeSummary.tone)}`}
					>
						<div className={styles.cardHead}>
							<h2 className={styles.sectionTitle}>Wyniki głosowania</h2>
							<span
								className={`${styles.pill} ${getPillClassForTone(batchOutcomeSummary.tone)}`}
							>
								{batchOutcomeSummary.verdict}
							</span>
						</div>

						<p className={styles.cardMeta}>
							Przeszło: {batchOutcomeSummary.passedCount} · Nie przeszło:{" "}
							{batchOutcomeSummary.rejectedCount} · Remis:{" "}
							{batchOutcomeSummary.tieCount}
							{batchOutcomeSummary.unknownCount > 0
								? ` · Brak rozbicia na głosy w API: ${batchOutcomeSummary.unknownCount}`
								: ""}
						</p>

						{batchOutcomeSummary.hasAnyCounts && (
							<div className={styles.statGridCompact}>
								<Stat
									label="Suma głosów ZA"
									value={batchOutcomeSummary.sumFor}
									accent
								/>
								<Stat
									label="Suma głosów PRZECIW"
									value={batchOutcomeSummary.sumAgainst}
								/>
								<Stat
									label="Suma wstrzymań"
									value={batchOutcomeSummary.sumAbstain}
								/>
							</div>
						)}
					</div>
				</section>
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
								votesFor: null,
								votesAgainst: null,
								abstained: null,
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
							const qCounts = extractVoteCounts(stats, excludedIdSet);
							const qOutcome = evaluateOutcome(
								qCounts.votesFor,
								qCounts.votesAgainst,
								qCounts.abstained,
							);

							return (
								<article
									key={q.id}
									className={`${styles.card} ${!isLive ? getCardClassForTone(qOutcome.tone) : ""}`}
								>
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
										{!isLive && (
											<span
												className={`${styles.pill} ${getPillClassForTone(qOutcome.tone)}`}
											>
												{qOutcome.verdict}
											</span>
										)}
									</div>

									<div className={styles.statGridCompact}>
										<Stat label="Zagłosowało" value={qVotedCount} accent />
										<Stat
											label="Brak głosu"
											value={Math.max(0, qEligibleCount - qVotedCount)}
										/>
										<Stat label="Frekwencja" value={`${qTurnout}%`} />
									</div>

									{!isLive && qOutcome.code !== "unknown" && (
										<p className={styles.cardMeta}>
											Za: {qCounts.votesFor ?? 0} · Przeciw:{" "}
											{qCounts.votesAgainst ?? 0} · Wstrzymało się:{" "}
											{qCounts.abstained ?? 0}
										</p>
									)}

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