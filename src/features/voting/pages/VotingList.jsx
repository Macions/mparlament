import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import styles from "./VotingList.module.css";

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

function formatChoiceLabel(choice) {
	switch (choice) {
		case "for":
			return "ZA";
		case "against":
			return "PRZECIW";
		case "abstain":
		case "abstained":
			return "WSTRZYMANIE";
		default:
			return null;
	}
}

function hasUserVoted(vote, currentUserId = null) {
	if (!vote) return false;
	if (
		vote.hasVoted === true ||
		vote.has_voted === true ||
		vote.voted === true ||
		vote.alreadyVoted === true ||
		vote.already_voted === true
	) {
		return true;
	}
	if (vote.myVote != null || vote.my_vote != null || vote.userVote != null) {
		return true;
	}
	if (Array.isArray(vote.myAnswers) && vote.myAnswers.length > 0) {
		return true;
	}
	if (Array.isArray(vote.my_answers) && vote.my_answers.length > 0) {
		return true;
	}
	if (currentUserId != null && Array.isArray(vote.votedUserIds)) {
		return vote.votedUserIds.map(String).includes(String(currentUserId));
	}
	if (currentUserId != null && Array.isArray(vote.voted_user_ids)) {
		return vote.voted_user_ids.map(String).includes(String(currentUserId));
	}
	return false;
}

function getUserVoteBadgeText(vote) {
	const rawChoice =
		vote?.myVote ?? vote?.my_vote ?? vote?.userVote ?? vote?.user_vote ?? null;
	const formatted = formatChoiceLabel(rawChoice);
	if (formatted) {
		return `Zagłosowano · ${formatted}`;
	}
	const answers = vote?.myAnswers ?? vote?.my_answers;
	if (Array.isArray(answers) && answers.length > 0) {
		return `Zagłosowano (${answers.length})`;
	}
	return "Zagłosowano";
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

function parseJsonArray(val, fallback = []) {
	if (Array.isArray(val)) return val;
	if (typeof val === "string") {
		const trimmed = val.trim();
		if (!trimmed) return fallback;
		try {
			const parsed = JSON.parse(trimmed);
			return Array.isArray(parsed) ? parsed : fallback;
		} catch {
			return fallback;
		}
	}
	return fallback;
}

function getVoteAccessType(vote) {
	return (
		vote?.recipientsType ??
		vote?.recipients_type ??
		vote?.accessType ??
		vote?.access_type ??
		vote?.eligibility ??
		vote?.visibility ??
		vote?.audience ??
		"all"
	);
}

function normalizePerson(item, index = 0) {
	if (!item) return null;
	if (typeof item === "string" || typeof item === "number") {
		const id = String(item);
		return {
			id,
			name: `Użytkownik #${id}`,
			club: "",
			role: "",
		};
	}

	const rawId =
		item.userId ??
		item.user_id ??
		item.parliamentarianId ??
		item.parliamentarian_id ??
		item.id ??
		`person_${index}`;

	const fullName =
		item.name ||
		item.fullName ||
		item.full_name ||
		[item.firstName || item.first_name, item.lastName || item.last_name]
			.filter(Boolean)
			.join(" ")
			.trim() ||
		item.username ||
		`Użytkownik #${rawId}`;

	const club =
		item.club ||
		item.clubName ||
		item.club_name ||
		item.faction ||
		"";

	const role =
		item.role ||
		(Array.isArray(item.functions) && item.functions.length > 0
			? item.functions.join(", ")
			: item.function || "");

	return {
		id: String(rawId),
		name: fullName,
		club: String(club),
		role: String(role),
	};
}

function canUserVote(vote, user, presentUserIds, isAdmin) {
	if (!vote) return false;
	if (isAdmin) return true;

	const uid = user?.id != null ? String(user.id) : null;
	const excluded = parseJsonArray(
		vote.excludedUsers ??
		vote.excluded_users ??
		vote.excludedIds ??
		vote.excluded_ids,
	).map(String);

	if (uid != null && excluded.includes(uid)) {
		return false;
	}

	const accessType = getVoteAccessType(vote);
	if (accessType === "all" || accessType === "public") {
		return true;
	}

	if (Array.isArray(vote.eligibleUsers)) {
		if (!uid) return false;
		return vote.eligibleUsers.some((person) => {
			const pid =
				typeof person === "object" && person !== null
					? (person.id ?? person.userId ?? person.user_id)
					: person;
			return pid != null && String(pid) === uid;
		});
	}

	if (accessType === "session_present") {
		if (presentUserIds instanceof Set) {
			return uid != null && presentUserIds.has(uid);
		}
		if (typeof vote.isUserPresent === "boolean") return vote.isUserPresent;
		if (typeof vote.is_user_present === "boolean") return vote.is_user_present;
		if (typeof user?.isPresent === "boolean") return user.isPresent;
		if (typeof user?.is_present === "boolean") return user.is_present;
		return false;
	}

	if (accessType === "members") {
		const members = parseJsonArray(vote.selectedMembers ?? vote.members);
		return uid != null && members.map(String).includes(uid);
	}

	if (accessType === "groups") {
		const groups = parseJsonArray(vote.selectedGroups ?? vote.groups);
		const userGroups = [
			user?.role,
			...(Array.isArray(user?.roles) ? user.roles : []),
			...(Array.isArray(user?.groups) ? user.groups : []),
			...(Array.isArray(user?.functions) ? user.functions : []),
		]
			.filter(Boolean)
			.map(String);
		return groups.some((g) => userGroups.includes(String(g)));
	}

	return true;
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

function compareNaturalTitle(a, b) {
	const titleA = String(a?.title ?? "").trim();
	const titleB = String(b?.title ?? "").trim();
	return titleA.localeCompare(titleB, "pl", {
		numeric: true,
		sensitivity: "base",
	});
}

/* ─── Component ─── */

export default function Votings() {
	const [votes, setVotes] = useState([]);
	const [filter, setFilter] = useState("all");
	const [categoryFilter, setCategoryFilter] = useState("all");
	const [search, setSearch] = useState("");
	const [sortBy, setSortBy] = useState("title");
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [isAdmin, setIsAdmin] = useState(false);
	const [userId, setUserId] = useState(null);
	const [user, setUser] = useState(null);
	const [now, setNow] = useState(Date.now());

	// Lista obecnych na aktualnym posiedzeniu
	const [presentUserIds, setPresentUserIds] = useState(null);
	const [presentPeople, setPresentPeople] = useState([]);
	const [loadingAttendance, setLoadingAttendance] = useState(false);
	const [attendanceRefreshNotice, setAttendanceRefreshNotice] = useState("");

	const [archivingId, setArchivingId] = useState(null);
	const [showArchiveModal, setShowArchiveModal] = useState(false);

	// Modal aktywacji: czas trwania, opóźnienie i wykluczenia z głosowania
	const [showActivateModal, setShowActivateModal] = useState(false);
	const [activatingVote, setActivatingVote] = useState(null);
	const [activationDurationMinutes, setActivationDurationMinutes] = useState(15);
	const [activationStartDelayMinutes, setActivationStartDelayMinutes] = useState(0);
	const [excludedIds, setExcludedIds] = useState([]);
	const [eligibleSearch, setEligibleSearch] = useState("");
	const [activatingSubmitting, setActivatingSubmitting] = useState(false);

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

	/* Pobierz listę obecności z bazy (dla sesji głosowania lub bieżącej sesji) */
	const fetchSessionPresence = useCallback(
		async (targetVote = null, showFeedback = false) => {
			if (!token) return;
			setLoadingAttendance(true);
			if (showFeedback) setAttendanceRefreshNotice("");

			try {
				const sessionId =
					targetVote?.sessionId ?? targetVote?.session_id ?? null;

				if (sessionId) {
					const attRes = await fetch(
						`/api/attendance?sessionId=${encodeURIComponent(sessionId)}`,
						{ headers: { Authorization: `Bearer ${token}` } },
					);
					if (attRes.ok) {
						const attData = await attRes.json().catch(() => ({}));
						const rows = Array.isArray(attData?.rows)
							? attData.rows
							: Array.isArray(attData?.attendance)
								? attData.attendance
								: Array.isArray(attData)
									? attData
									: [];
						const presentRows = rows.filter(
							(r) => r.status === "present" || r.status === "late",
						);
						const normalizedList = presentRows
							.map((r, idx) =>
								normalizePerson(
									{
										...r,
										id: r.userId ?? r.user_id ?? r.user?.id ?? r.id,
										name: r.name || r.user?.name || r.email,
										club: r.club || r.user?.club || "",
									},
									idx,
								),
							)
							.filter(Boolean);

						const uniqueMap = new Map();
						for (const p of normalizedList) {
							if (!uniqueMap.has(p.id)) uniqueMap.set(p.id, p);
						}
						const deduped = Array.from(uniqueMap.values());
						setPresentPeople(deduped);
						setPresentUserIds(new Set(deduped.map((p) => String(p.id))));
						if (showFeedback) {
							setAttendanceRefreshNotice(
								`Pobrano z bazy: ${deduped.length} obecnych.`,
							);
						}
						return;
					}
				}

				const res = await fetch("/api/sessions/current", {
					headers: { Authorization: `Bearer ${token}` },
				});
				if (!res.ok) return;
				const raw = await res.json();
				const data =
					raw?.session && typeof raw.session === "object" ? raw.session : raw;

				const rawPresent =
					data?.presentUsers ??
					data?.present_users ??
					data?.presentIds ??
					data?.present_ids ??
					data?.attendance ??
					data?.attendees ??
					null;

				if (Array.isArray(rawPresent)) {
					const normalizedList = rawPresent
						.map((item, idx) => normalizePerson(item, idx))
						.filter(Boolean);

					const uniqueMap = new Map();
					for (const p of normalizedList) {
						if (!uniqueMap.has(p.id)) uniqueMap.set(p.id, p);
					}
					const deduped = Array.from(uniqueMap.values());
					setPresentPeople(deduped);
					setPresentUserIds(new Set(deduped.map((p) => String(p.id))));
					if (showFeedback) {
						setAttendanceRefreshNotice(
							`Pobrano z bazy: ${deduped.length} obecnych.`,
						);
					}
				}
			} catch {
				// brak listy obecności nie przerywa działania widoku
			} finally {
				setLoadingAttendance(false);
			}
		},
		[token],
	);

	useEffect(() => {
		fetchSessionPresence();
	}, [fetchSessionPresence]);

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
			const data = await res.json().catch(() => ({}));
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

	/* Otwarcie modala aktywacji głosowania */
	const openActivateModal = (vote) => {
		setError("");
		setNotice("");
		setAttendanceRefreshNotice("");
		setActivatingVote(vote);
		setActivationDurationMinutes(15);
		setActivationStartDelayMinutes(0);
		setEligibleSearch("");

		const initialExcluded = parseJsonArray(
			vote?.excludedUsers ??
			vote?.excluded_users ??
			vote?.excludedIds ??
			vote?.excluded_ids,
		).map(String);
		setExcludedIds(initialExcluded);
		setShowActivateModal(true);
		fetchSessionPresence(vote, false);
	};

	const closeActivateModal = () => {
		if (activatingSubmitting) return;
		setShowActivateModal(false);
		setActivatingVote(null);
		setEligibleSearch("");
		setAttendanceRefreshNotice("");
	};

	const toggleExcludePerson = (personId) => {
		const idStr = String(personId);
		setExcludedIds((prev) =>
			prev.includes(idStr)
				? prev.filter((item) => item !== idStr)
				: [...prev, idStr],
		);
	};

	// Lista osób uprawnionych do aktywowanego głosowania
	const eligiblePeople = useMemo(() => {
		if (!activatingVote) return [];

		let baseList = [];
		const accessType = getVoteAccessType(activatingVote);
		const memberIds = parseJsonArray(
			activatingVote.selectedMembers ?? activatingVote.members,
		).map(String);

		if (
			Array.isArray(activatingVote.eligibleUsers) &&
			activatingVote.eligibleUsers.length > 0
		) {
			baseList = activatingVote.eligibleUsers
				.map((item, idx) => normalizePerson(item, idx))
				.filter(Boolean);
		} else {
			baseList = presentPeople;
			if (
				(accessType === "members" || baseList.length === 0) &&
				memberIds.length > 0
			) {
				const byId = new Map(presentPeople.map((p) => [String(p.id), p]));
				baseList = memberIds.map((id, idx) =>
					byId.get(id) || normalizePerson({ id }, idx),
				);
			}
		}

		const q = eligibleSearch.trim().toLowerCase();
		if (!q) return baseList;
		return baseList.filter((p) =>
			`${p.name} ${p.club} ${p.role} ${p.id}`.toLowerCase().includes(q),
		);
	}, [activatingVote, presentPeople, eligibleSearch]);

	const activeEligibleCount = useMemo(() => {
		const total = eligiblePeople.length;
		const excludedSet = new Set(excludedIds.map(String));
		const excludedVisible = eligiblePeople.filter((p) =>
			excludedSet.has(String(p.id)),
		).length;
		return Math.max(0, total - excludedVisible);
	}, [eligiblePeople, excludedIds]);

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

	const handleActivateSubmit = async (e) => {
		e?.preventDefault?.();
		if (!activatingVote) return;

		const safeDurationMin = Math.max(1, Number(activationDurationMinutes) || 1);
		const safeDelayMin = Math.max(0, Number(activationStartDelayMinutes) || 0);

		try {
			setActivatingSubmitting(true);
			setError("");
			setNotice("");

			const startTime = new Date(Date.now() + safeDelayMin * 60000);
			const endTime = new Date(startTime.getTime() + safeDurationMin * 60000);

			const res = await fetch(`/api/votings/${activatingVote.id}/activate`, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					startTime: startTime.toISOString(),
					endTime: endTime.toISOString(),
					duration: Number((safeDurationMin / 60).toFixed(4)),
					durationMinutes: safeDurationMin,
					delay: safeDelayMin,
					excludedUsers: excludedIds,
					excluded_users: excludedIds,
				}),
			});

			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się aktywować głosowania");
			}

			await fetchVotings();
			setShowActivateModal(false);
			setActivatingVote(null);
			setEligibleSearch("");
			setAttendanceRefreshNotice("");
			setNotice(
				excludedIds.length > 0
					? `Głosowanie zostało aktywowane (czas: ${safeDurationMin} min, wykluczono: ${excludedIds.length}).`
					: `Głosowanie zostało aktywowane (czas trwania: ${safeDurationMin} min).`,
			);
		} catch (err) {
			setError(err.message);
		} finally {
			setActivatingSubmitting(false);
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
			if (!res.ok && res.status !== 404) {
				throw new Error(data.message || "Nie udało się usunąć głosowania");
			}
			setVotes((prev) => prev.filter((item) => item.id !== vote.id));
			await fetchVotings();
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
			if (!isAdmin && !canUserVote(v, user, presentUserIds, isAdmin)) {
				return;
			}
			const st = getVoteStatus(v, now);
			if (st === "archived") {
				acc.archived += 1;
			} else {
				acc.all += 1;
				if (st in acc) acc[st] += 1;
			}
		});
		return acc;
	}, [votes, now, isAdmin, user, presentUserIds]);

	const categories = useMemo(() => {
		const set = new Set();
		votes.forEach((v) => {
			if (!isAdmin && !canUserVote(v, user, presentUserIds, isAdmin)) {
				return;
			}
			if (v?.category) set.add(v.category);
		});
		return Array.from(set);
	}, [votes, isAdmin, user, presentUserIds]);

	const filteredVotes = useMemo(() => {
		const q = search.trim().toLowerCase();

		const list = votes.filter((vote) => {
			if (!isAdmin && !canUserVote(vote, user, presentUserIds, isAdmin)) {
				return false;
			}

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
				case "newest":
					return startB - startA || -idDiff;
				case "title":
				default:
					return compareNaturalTitle(a, b) || startA - startB || idDiff;
			}
		});
	}, [votes, now, filter, categoryFilter, search, sortBy, isAdmin, user, presentUserIds]);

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
								className={`${styles.statusTab} ${filter === t.key ? styles.statusTabActive : ""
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
							const alreadyVoted = hasUserVoted(vote, userId);
							const isEligibleToVote = canUserVote(
								vote,
								user,
								presentUserIds,
								false,
							);
							const canVoteNow =
								status === "active" && isEligibleToVote && !alreadyVoted;
							const canLiveView = canManage && status === "active";
							const canEdit =
								canManage && (status === "active" || status === "upcoming");
							const canArchive = canManage && status === "finished";
							const canActivate = canManage && status === "upcoming";
							const canDelete = canManage;
							const isDeleting = deletingId === vote.id;

							return (
								<li
									key={vote.id}
									className={`${styles.item} ${styles[`item--${status}`] ?? ""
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
											</p>
										)}

										{status === "finished" && result && (
											<p className={styles.itemResult}>
												{result === "passed" &&
													`Przyjęto (${vote.votesFor ?? 0} za / ${vote.votesAgainst ?? 0} przeciw)`}
												{result === "rejected" &&
													`Odrzucono (${vote.votesFor ?? 0} za / ${vote.votesAgainst ?? 0} przeciw)`}
												{result === "tie" &&
													`Remis (${vote.votesFor ?? 0} za / ${vote.votesAgainst ?? 0} przeciw)`}
											</p>
										)}
									</div>

									<div className={styles.itemSide}>
										<div className={styles.itemBadges}>
											{alreadyVoted && (
												<span
													className={`${styles.pill} ${styles["pill--ok"]}`}
												>
													{getUserVoteBadgeText(vote)}
												</span>
											)}
											<StatusPill status={status} />
										</div>

										<div className={styles.itemActions}>
											{canVoteNow ? (
												<Link
													to={`/glosowania/${vote.id}`}
													className={`${styles.btn} ${styles.btnPrimary}`}
												>
													Głosuj teraz
												</Link>
											) : (
												<Link
													to={`/glosowania/${vote.id}`}
													className={`${styles.btn} ${styles.btnGhost}`}
												>
													Szczegóły
												</Link>
											)}

											{canLiveView && (
												<Link
													to={`/glosowanie/${vote.id}/live`}
													className={`${styles.btn} ${styles.btnPrimary}`}
												>
													Live
												</Link>
											)}

											{canEdit && (
												<Link
													to={`/glosowania/${vote.id}/edytuj`}
													className={`${styles.btn} ${styles.btnGhost}`}
												>
													Edytuj
												</Link>
											)}

											{canActivate && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnPrimary}`}
													onClick={() => openActivateModal(vote)}
												>
													Aktywuj
												</button>
											)}

											{canManage && status === "active" && (
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => handleFinish(vote.id)}
												>
													Zakończ
												</button>
											)}

											{canArchive && (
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

			{/* Modal aktywacji: czas trwania + odświeżenie obecności + wykluczenia */}
			{showActivateModal && activatingVote && (
				<div
					className={styles.modalOverlay}
					role="dialog"
					aria-modal="true"
					aria-labelledby="activate-modal-title"
				>
					<form className={styles.modal} onSubmit={handleActivateSubmit}>
						<h2 id="activate-modal-title" className={styles.modalTitle}>
							Aktywuj głosowanie
						</h2>
						<p className={styles.modalText}>
							<strong>{activatingVote.title}</strong> — ustaw czas trwania oraz
							sprawdź listę osób uprawnionych.
						</p>

						<div className={styles.fields}>
							<label className={styles.field}>
								<span className={styles.fieldLabel}>
									Czas trwania (minuty)
								</span>
								<input
									type="number"
									min="1"
									max="1440"
									className={styles.input}
									value={activationDurationMinutes}
									onChange={(e) =>
										setActivationDurationMinutes(
											Math.max(1, Number(e.target.value) || 1),
										)
									}
									required
								/>
							</label>

							<div className={styles.itemActions}>
								{[5, 10, 15, 30, 60].map((mins) => (
									<button
										key={mins}
										type="button"
										className={`${styles.btn} ${activationDurationMinutes === mins
											? styles.btnPrimary
											: styles.btnGhost
											}`}
										onClick={() => setActivationDurationMinutes(mins)}
									>
										{mins < 60 ? `${mins} min` : "1 godz."}
									</button>
								))}
							</div>

							<label className={styles.field}>
								<span className={styles.fieldLabel}>
									Opóźnienie startu (minuty)
								</span>
								<input
									type="number"
									min="0"
									max="1440"
									className={styles.input}
									value={activationStartDelayMinutes}
									onChange={(e) =>
										setActivationStartDelayMinutes(
											Math.max(0, Number(e.target.value) || 0),
										)
									}
								/>
							</label>

							<div className={styles.field}>
								<div className={styles.itemActions}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnGhost}`}
										disabled={loadingAttendance || activatingSubmitting}
										onClick={() => fetchSessionPresence(activatingVote, true)}
									>
										{loadingAttendance
											? "Pobieranie obecności…"
											: "Pobierz ponownie listę obecności z bazy"}
									</button>
									<span className={styles.muted}>
										Uprawnionych po wykluczeniach: {activeEligibleCount}
									</span>
								</div>
								{attendanceRefreshNotice && (
									<p className={styles.muted}>{attendanceRefreshNotice}</p>
								)}
							</div>

							{eligiblePeople.length > 0 && (
								<div className={styles.field}>
									<label className={styles.field}>
										<span className={styles.fieldLabel}>
											Osoby uprawnione (zaznaczone = wykluczone)
										</span>
										<input
											type="search"
											className={styles.input}
											placeholder="Filtruj osoby po imieniu, nazwisku lub klubie…"
											value={eligibleSearch}
											onChange={(e) => setEligibleSearch(e.target.value)}
										/>
									</label>
									<ul className={styles.list}>
										{eligiblePeople.map((person) => {
											const isExcluded = excludedIds.includes(String(person.id));
											return (
												<li key={person.id} className={styles.item}>
													<label className={styles.field}>
														<span>
															<input
																type="checkbox"
																checked={isExcluded}
																onChange={() => toggleExcludePerson(person.id)}
															/>{" "}
															<strong>{person.name}</strong>
															{person.club ? ` (${person.club})` : ""}
														</span>
													</label>
												</li>
											);
										})}
									</ul>
								</div>
							)}
						</div>

						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								disabled={activatingSubmitting}
								onClick={closeActivateModal}
							>
								Anuluj
							</button>
							<button
								type="submit"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={activatingSubmitting}
							>
								{activatingSubmitting ? "Aktywowanie…" : "Aktywuj głosowanie"}
							</button>
						</div>
					</form>
				</div>
			)}

			{/* Modal archiwizacji */}
			{showArchiveModal && archivingId != null && (
				<div
					className={styles.modalOverlay}
					role="dialog"
					aria-modal="true"
					aria-labelledby="archive-modal-title"
				>
					<div className={styles.modal}>
						<h2 id="archive-modal-title" className={styles.modalTitle}>
							Archiwizuj głosowanie
						</h2>
						<p className={styles.modalText}>
							Czy na pewno zarchiwizować to głosowanie? Zostanie przeniesione do
							zakładki „Zarchiwizowane”.
						</p>
						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() => {
									setShowArchiveModal(false);
									setArchivingId(null);
								}}
							>
								Anuluj
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={() => handleArchive(archivingId)}
							>
								Potwierdź archiwizację
							</button>
						</div>
					</div>
				</div>
			)}
		</>
	);
}