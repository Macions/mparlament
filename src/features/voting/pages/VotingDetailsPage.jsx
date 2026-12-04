import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import styles from "./VotingDetailsPage.module.css";
import { Lock, Check, X, Minus, Trash2 } from "lucide-react";

function normalizeVoteCode(raw) {
	if (raw == null) return null;
	if (typeof raw === "object") {
		return normalizeVoteCode(
			raw.vote ?? raw.choice ?? raw.option ?? raw.value ?? raw.type ?? null,
		);
	}
	const val = String(raw).trim().toLowerCase();
	if (!val) return null;
	if (["for", "za", "yes", "tak", "approve", "approved"].includes(val)) {
		return "for";
	}
	if (["against", "przeciw", "no", "nie", "reject", "rejected"].includes(val)) {
		return "against";
	}
	if (
		[
			"abstain",
			"abstained",
			"wstrzymanie",
			"wstrzymalem",
			"wstrzymałem",
			"wstrzymala",
			"wstrzymała",
		].includes(val)
	) {
		return "abstain";
	}
	return val;
}

function formatVote(v, customOptions = []) {
	const code = normalizeVoteCode(v);
	if (!code) return "BRAK";
	if (code === "for") return "ZA";
	if (code === "against") return "PRZECIW";
	if (code === "abstain") return "WSTRZYMANIE";

	const matchedOption = customOptions.find(
		(opt) => String(opt.id).toLowerCase() === code,
	);
	if (matchedOption?.label) return matchedOption.label;
	return String(v);
}

function getVoteBadgeModifier(v) {
	const code = normalizeVoteCode(v);
	if (!code) return styles.vote_missing;
	if (code === "for") return styles.vote_for || "";
	if (code === "against") return styles.vote_against || "";
	if (code === "abstain") return styles.vote_abstain || "";
	return styles.vote_custom || "";
}

function extractVoterEntry(entry, idx = 0) {
	if (!entry) return null;
	const userObj =
		entry.user && typeof entry.user === "object"
			? entry.user
			: entry.member && typeof entry.member === "object"
				? entry.member
				: null;

	const id =
		entry.id ?? entry.userId ?? entry.memberId ?? userObj?.id ?? `voter-${idx}`;

	const firstName =
		entry.firstName ??
		entry.first_name ??
		userObj?.firstName ??
		userObj?.first_name ??
		"";
	const lastName =
		entry.lastName ??
		entry.last_name ??
		userObj?.lastName ??
		userObj?.last_name ??
		"";
	const combinedName = `${firstName} ${lastName}`.trim();

	const name =
		entry.name ??
		entry.fullName ??
		entry.userName ??
		entry.username ??
		userObj?.name ??
		userObj?.fullName ??
		(combinedName || `Użytkownik ${id}`);

	const club =
		entry.club ??
		entry.clubName ??
		entry.group ??
		entry.groupName ??
		userObj?.club ??
		userObj?.clubName ??
		userObj?.group ??
		"—";

	const rawVote =
		entry.vote ??
		entry.choice ??
		entry.option ??
		entry.userVote ??
		entry.value ??
		entry.ballot ??
		null;

	const normalizedVote = normalizeVoteCode(rawVote);

	return {
		id,
		name,
		club,
		rawVote,
		vote: normalizedVote,
		votedAt: entry.votedAt ?? entry.voted_at ?? entry.createdAt ?? null,
	};
}

function getSingleVoters(vote) {
	const rawList = Array.isArray(vote?.votedUsers)
		? vote.votedUsers
		: Array.isArray(vote?.voters)
			? vote.voters
			: Array.isArray(vote?.votes)
				? vote.votes
				: Array.isArray(vote?.ballots)
					? vote.ballots
					: [];

	return rawList
		.map((item, idx) => extractVoterEntry(item, idx))
		.filter(Boolean);
}

function getQuestionVoters(vote, question) {
	const qId = question?.questionId ?? question?.id;
	const qIdx = question?.index ?? question?.order ?? null;

	let rawVoters = [];

	if (Array.isArray(vote?.votersPerQuestion)) {
		const matched = vote.votersPerQuestion.find((entry) => {
			const entryQId = entry?.questionId ?? entry?.id;
			if (qId != null && entryQId != null && String(entryQId) === String(qId)) {
				return true;
			}
			if (qIdx != null && entry?.questionIndex != null) {
				return Number(entry.questionIndex) === Number(qIdx);
			}
			return false;
		});
		if (matched) {
			rawVoters = Array.isArray(matched.voters)
				? matched.voters
				: Array.isArray(matched.votedUsers)
					? matched.votedUsers
					: Array.isArray(matched.votes)
						? matched.votes
						: [];
		}
	}

	if (rawVoters.length === 0 && Array.isArray(question?.voters)) {
		rawVoters = question.voters;
	} else if (rawVoters.length === 0 && Array.isArray(question?.votedUsers)) {
		rawVoters = question.votedUsers;
	} else if (rawVoters.length === 0 && Array.isArray(question?.votes)) {
		rawVoters = question.votes;
	}

	return rawVoters
		.map((item, idx) => extractVoterEntry(item, idx))
		.filter(Boolean);
}

function isVoteAnonymous(vote) {
	if (!vote) return false;
	if (typeof vote.isAnonymous === "boolean") return vote.isAnonymous;
	if (typeof vote.is_anonymous === "boolean") return vote.is_anonymous;
	if (typeof vote.anonymous === "boolean") return vote.anonymous;
	if (typeof vote.isSecret === "boolean") return vote.isSecret;
	if (typeof vote.is_secret === "boolean") return vote.is_secret;
	if (typeof vote.secret === "boolean") return vote.secret;
	return false;
}

function getResult(vote) {
	const forV = vote.votesFor ?? 0;
	const againstV = vote.votesAgainst ?? 0;
	if (forV > againstV) return "passed";
	if (forV < againstV) return "rejected";
	return "tie";
}

function getStatusLabel(vote) {
	const now = Date.now();
	const start = new Date(vote.startTime).getTime();
	const end = new Date(vote.endTime).getTime();
	if (vote.status === "archived") return "Zarchiwizowane";
	if (vote.status === "closed" || vote.status === "finished")
		return "Zakończone";
	if (!Number.isNaN(start) && now < start) return "Oczekuje";
	if (!Number.isNaN(start) && !Number.isNaN(end) && now >= start && now < end)
		return "Trwa";
	return "Zakończone";
}

function getStatusTone(vote) {
	const now = Date.now();
	const start = new Date(vote.startTime).getTime();
	const end = new Date(vote.endTime).getTime();
	if (vote.status === "archived") return "neutral";
	if (vote.status === "closed" || vote.status === "finished") return "ok";
	if (!Number.isNaN(start) && now < start) return "neutral";
	if (!Number.isNaN(start) && !Number.isNaN(end) && now >= start && now < end)
		return "warn";
	return "ok";
}

function getStatusClass(vote) {
	const now = Date.now();
	const start = new Date(vote.startTime).getTime();
	const end = new Date(vote.endTime).getTime();
	if (vote.status === "archived") return "archived";
	if (vote.status === "closed" || vote.status === "finished") return "finished";
	if (!Number.isNaN(start) && now < start) return "upcoming";
	if (!Number.isNaN(start) && !Number.isNaN(end) && now >= start && now < end)
		return "active";
	return "finished";
}

function getRecipientsLabel(vote) {
	switch (vote.recipientsType) {
		case "all":
			return "Wszyscy członkowie";
		case "session_present":
			return "Obecni na posiedzeniu";
		case "groups":
			return "Wybrane grupy";
		case "members":
			return "Wybrani członkowie";
		default:
			return "Nieokreślone";
	}
}

function formatDateTime(raw) {
	if (!raw) return "Brak daty";
	const d = new Date(raw);
	if (Number.isNaN(d.getTime())) return String(raw);
	return d.toLocaleString("pl-PL", {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function getVoteQuestionsInOrder(vote, linkedItems = {}) {
	const rawList = Array.isArray(vote?.questions)
		? vote.questions
		: Array.isArray(vote?.resultsPerQuestion)
			? vote.resultsPerQuestion
			: [];

	const sorted = [...rawList].sort((a, b) => {
		const orderA = Number(a?.order ?? a?.position ?? a?.index ?? NaN);
		const orderB = Number(b?.order ?? b?.position ?? b?.index ?? NaN);
		if (!Number.isNaN(orderA) && !Number.isNaN(orderB) && orderA !== orderB) {
			return orderA - orderB;
		}
		return 0;
	});

	if (sorted.length > 0) {
		return sorted.map((q, idx) => {
			const qKey = q?.id ?? q?.questionId ?? idx;
			const linked = linkedItems[qKey] ?? null;
			const rawOptions = Array.isArray(q?.options)
				? q.options
				: Array.isArray(q?.choices)
					? q.choices
					: null;

			const options =
				rawOptions && rawOptions.length > 0
					? rawOptions.map((opt, oIdx) =>
							typeof opt === "string"
								? { id: opt, label: opt, order: oIdx + 1 }
								: {
										id: opt?.id ?? opt?.value ?? oIdx,
										label: opt?.label ?? opt?.text ?? opt?.title ?? String(opt),
										order: oIdx + 1,
									},
						)
					: [
							{ id: "for", label: "ZA", order: 1 },
							{ id: "against", label: "PRZECIW", order: 2 },
							{ id: "abstain", label: "WSTRZYMANIE", order: 3 },
						];

			return {
				id: qKey,
				number: String(idx + 1).padStart(2, "0"),
				text:
					q?.text ||
					q?.questionText ||
					q?.title ||
					linked?.title ||
					`Pytanie ${idx + 1}`,
				linkedItemType: q?.linkedItemType ?? null,
				linkedItemId: q?.linkedItemId ?? null,
				resolutionId: q?.resolutionId ?? linked?.resolutionId ?? null,
				linkedTitle: linked?.title || null,
				options,
			};
		});
	}

	const singleLinked = linkedItems.__single ?? null;
	const singleOptions =
		Array.isArray(vote?.options) && vote.options.length > 0
			? vote.options.map((opt, oIdx) =>
					typeof opt === "string"
						? { id: opt, label: opt, order: oIdx + 1 }
						: {
								id: opt?.id ?? opt?.value ?? oIdx,
								label: opt?.label ?? opt?.text ?? opt?.title ?? String(opt),
								order: oIdx + 1,
							},
				)
			: [
					{ id: "for", label: "ZA", order: 1 },
					{ id: "against", label: "PRZECIW", order: 2 },
					{ id: "abstain", label: "WSTRZYMANIE", order: 3 },
				];

	return [
		{
			id: vote?.id ?? "single",
			number: "01",
			text:
				vote?.question ||
				vote?.questionText ||
				vote?.title ||
				singleLinked?.title ||
				"Głosowanie",
			linkedItemType: vote?.linkedItemType ?? null,
			linkedItemId: vote?.linkedItemId ?? null,
			resolutionId: vote?.resolutionId ?? singleLinked?.resolutionId ?? null,
			linkedTitle: singleLinked?.title || null,
			options: singleOptions,
		},
	];
}

function StatusPill({ vote }) {
	const tone = getStatusTone(vote);
	return (
		<span className={`${styles.pill} ${styles[`pill--${tone}`]}`}>
			{getStatusLabel(vote)}
		</span>
	);
}

function VoteChoiceBadge({ voteValue, customOptions = [] }) {
	const code = normalizeVoteCode(voteValue);
	return (
		<span className={`${styles.voteBadge} ${getVoteBadgeModifier(code)}`}>
			{code === "for" && <Check size={12} />}
			{code === "against" && <X size={12} />}
			{code === "abstain" && <Minus size={12} />}
			{formatVote(code, customOptions)}
		</span>
	);
}

function VotersTable({ voters, customOptions = [], emptyMessage }) {
	if (!voters || voters.length === 0) {
		return (
			<p className={styles.muted}>
				{emptyMessage || "Brak danych o głosujących."}
			</p>
		);
	}

	return (
		<div className={styles.tableWrap}>
			<table className={styles.table}>
				<thead>
					<tr>
						<th className={styles.th}>Lp.</th>
						<th className={styles.th}>Imię i nazwisko</th>
						<th className={styles.th}>Klub</th>
						<th className={styles.th}>Głos</th>
					</tr>
				</thead>
				<tbody>
					{voters.map((voter, index) => (
						<tr key={`${voter.id}-${index}`} className={styles.tr}>
							<td className={`${styles.td} ${styles.tdIndex}`}>{index + 1}</td>
							<td className={styles.td}>
								<strong>{voter.name || `Użytkownik ${voter.id}`}</strong>
							</td>
							<td className={styles.td}>{voter.club || "—"}</td>
							<td className={styles.td}>
								<VoteChoiceBadge
									voteValue={voter.vote}
									customOptions={customOptions}
								/>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export default function VotingDetailsPage() {
	const { id } = useParams();
	const navigate = useNavigate();

	const [vote, setVote] = useState(null);
	const [linkedItems, setLinkedItems] = useState({});
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [isAdmin, setIsAdmin] = useState(false);
	const [currentUserId, setCurrentUserId] = useState(null);
	const [deleting, setDeleting] = useState(false);
	const [recipientsDetails, setRecipientsDetails] = useState(null);

	const token = localStorage.getItem("token");
	const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

	useEffect(() => {
		async function fetchUser() {
			if (!token) return;
			try {
				const res = await fetch("/api/auth/me", {
					headers: authHeaders,
				});
				if (!res.ok) throw new Error();
				const user = await res.json();
				setCurrentUserId(user.id ?? null);
				setIsAdmin(
					user.role === "admin" ||
						user.permissions?.includes("MANAGE_VOTINGS") === true,
				);
			} catch {
				setIsAdmin(false);
				setCurrentUserId(null);
			}
		}
		fetchUser();
	}, [token]);

	useEffect(() => {
		async function fetchLinked(type, itemId) {
			if (!type || type === "none" || !itemId) return null;
			let endpoint = "";
			if (type === "resolution") {
				endpoint = `/api/resolutions/${encodeURIComponent(itemId)}`;
			} else if (type === "amendment") {
				endpoint = `/api/amendments/${encodeURIComponent(itemId)}`;
			}
			if (!endpoint) return null;

			try {
				const res = await fetch(endpoint, { headers: authHeaders });
				if (!res.ok) return null;
				const linkedData = await res.json();
				return linkedData.data || linkedData;
			} catch {
				return null;
			}
		}

		async function fetchVote() {
			try {
				setLoading(true);
				setError("");
				const res = await fetch(`/api/votings/${id}`, {
					headers: authHeaders,
				});
				const data = await res.json();
				if (!res.ok) {
					throw new Error(data.message || "Nie udało się pobrać głosowania");
				}
				setVote(data);

				if (data.votingMode === "batch" && Array.isArray(data.questions)) {
					const entries = await Promise.all(
						data.questions.map(async (q, idx) => {
							const qKey = q?.id ?? q?.questionId ?? idx;
							const item = await fetchLinked(q.linkedItemType, q.linkedItemId);
							return [qKey, item];
						}),
					);
					const map = {};
					for (const [k, val] of entries) {
						if (val) map[k] = val;
					}
					setLinkedItems(map);
				} else if (data.linkedItemType && data.linkedItemId) {
					const singleItem = await fetchLinked(
						data.linkedItemType,
						data.linkedItemId,
					);
					setLinkedItems(singleItem ? { __single: singleItem } : {});
				} else {
					setLinkedItems({});
				}

				if (data.recipientsType === "groups" && data.selectedGroups) {
					try {
						const groupsRes = await fetch("/api/groups", {
							headers: authHeaders,
						});
						const groupsData = await groupsRes.json();
						const list = Array.isArray(groupsData)
							? groupsData
							: (groupsData.groups ?? []);
						setRecipientsDetails({
							type: "groups",
							data: list.filter((g) => data.selectedGroups.includes(g.id)),
						});
					} catch {
						setRecipientsDetails({
							type: "groups",
							data: data.selectedGroups.map((gid) => ({
								id: gid,
								name: `Grupa ${gid}`,
							})),
						});
					}
				} else if (data.recipientsType === "members" && data.selectedMembers) {
					try {
						const membersRes = await fetch("/api/users", {
							headers: authHeaders,
						});
						const membersData = await membersRes.json();
						const list = Array.isArray(membersData)
							? membersData
							: (membersData.users ?? []);
						setRecipientsDetails({
							type: "members",
							data: list.filter((m) => data.selectedMembers.includes(m.id)),
						});
					} catch {
						setRecipientsDetails({
							type: "members",
							data: data.selectedMembers.map((mid) => ({
								id: mid,
								name: `Członek ${mid}`,
							})),
						});
					}
				} else if (data.recipientsType === "session_present") {
					setRecipientsDetails({
						type: "session_present",
						count:
							typeof data.totalEligible === "number"
								? data.totalEligible
								: Array.isArray(data.eligibleUsers)
									? data.eligibleUsers.length
									: null,
					});
				} else {
					setRecipientsDetails({ type: "all", data: null });
				}
			} catch (err) {
				setError(err.message);
			} finally {
				setLoading(false);
			}
		}
		fetchVote();
	}, [id, token]);

	const canDelete =
		Boolean(vote) &&
		(isAdmin ||
			(currentUserId != null &&
				Array.isArray(vote.managers) &&
				vote.managers.includes(currentUserId)));

	const handleDelete = async () => {
		if (!vote) return;
		const label = vote.title ? `„${vote.title}”` : `#${vote.id}`;
		if (
			!confirm(
				`Czy na pewno trwale usunąć głosowanie ${label}? Tej operacji nie można cofnąć.`,
			)
		) {
			return;
		}

		setDeleting(true);
		setError("");
		try {
			const res = await fetch(`/api/votings/${vote.id}`, {
				method: "DELETE",
				headers: authHeaders,
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || "Nie udało się usunąć głosowania");
			}
			navigate("/glosowania", { replace: true });
		} catch (err) {
			setError(err.message);
			setDeleting(false);
		}
	};

	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie…</p>
			</div>
		);
	}

	if (error && !vote) {
		return (
			<div className={styles.page}>
				<div className={styles.error} role="alert">
					{error}
				</div>
			</div>
		);
	}

	if (!vote) {
		return (
			<div className={styles.page}>
				<div className={styles.empty}>
					<p className={styles.emptyTitle}>Nie znaleziono głosowania</p>
					<p className={styles.emptyText}>
						Głosowanie mogło zostać usunięte lub zmienił się link.
					</p>
				</div>
			</div>
		);
	}

	const statusClass = getStatusClass(vote);
	const isBatch = vote.votingMode === "batch";
	const isFinished = statusClass === "finished" || statusClass === "archived";
	const isAnonymous = isVoteAnonymous(vote);
	const questionsInOrder = getVoteQuestionsInOrder(vote, linkedItems);

	const singleVoters = !isAnonymous && isFinished ? getSingleVoters(vote) : [];
	const castSingleVoters = singleVoters.filter((v) => v.vote != null);
	const missingSingleVoters = singleVoters.filter((v) => v.vote == null);

	const votesFor =
		vote.votesFor ?? castSingleVoters.filter((v) => v.vote === "for").length;
	const votesAgainst =
		vote.votesAgainst ??
		castSingleVoters.filter((v) => v.vote === "against").length;
	const abstained =
		vote.abstained ??
		castSingleVoters.filter((v) => v.vote === "abstain").length;
	const totalVotes =
		typeof vote.totalVotes === "number"
			? vote.totalVotes
			: votesFor + votesAgainst + abstained;

	const forPct = totalVotes > 0 ? Math.round((votesFor / totalVotes) * 100) : 0;
	const againstPct =
		totalVotes > 0 ? Math.round((votesAgainst / totalVotes) * 100) : 0;
	const abstainPct =
		totalVotes > 0 ? Math.round((abstained / totalVotes) * 100) : 0;
	const result = isFinished ? getResult(vote) : null;

	const recipientsLabel = getRecipientsLabel(vote);
	const categoryTranslations = {
		resolution: "Uchwała",
		law: "Ustawa",
		other: "Inne",
		bill: "Projekt ustawy",
		amendment: "Poprawka",
		motion: "Wniosek",
		committee: "Komisja",
		budget: "Budżet",
	};

	/* ─── Lista głosujących (single — po zakończeniu głosowania jawnego) ─── */
	const renderVotersList = () => {
		if (!isFinished) return null;

		if (isAnonymous) {
			return (
				<div className={styles.note}>
					<Lock size={16} />
					<span>
						Głosowanie było niejawne — lista głosujących nie jest dostępna.
					</span>
				</div>
			);
		}

		const rowsToShow =
			castSingleVoters.length > 0 ? castSingleVoters : singleVoters;

		if (rowsToShow.length === 0) {
			return (
				<div className={styles.votersSection}>
					<h3 className={styles.subTitle}>
						Lista głosujących (głosowanie jawne)
					</h3>
					<p className={styles.muted}>Brak danych o głosujących.</p>
				</div>
			);
		}

		const forList = castSingleVoters.filter((v) => v.vote === "for");
		const againstList = castSingleVoters.filter((v) => v.vote === "against");
		const abstainList = castSingleVoters.filter((v) => v.vote === "abstain");

		return (
			<div className={styles.votersSection}>
				<h3 className={styles.subTitle}>
					Lista głosujących (głosowanie jawne)
				</h3>

				<div className={styles.votersBreakdown}>
					<span className={styles.breakdownChip}>
						ZA: <strong>{forList.length}</strong>
					</span>
					<span className={styles.breakdownChip}>
						PRZECIW: <strong>{againstList.length}</strong>
					</span>
					<span className={styles.breakdownChip}>
						WSTRZYMANIE: <strong>{abstainList.length}</strong>
					</span>
					{missingSingleVoters.length > 0 && (
						<span className={styles.breakdownChip}>
							BRAK GŁOSU: <strong>{missingSingleVoters.length}</strong>
						</span>
					)}
				</div>

				<VotersTable
					voters={rowsToShow}
					customOptions={questionsInOrder[0]?.options || []}
				/>

				{missingSingleVoters.length > 0 && (
					<div className={styles.missingVotersBlock}>
						<h4 className={styles.subTitle}>
							Osoby bez oddanego głosu ({missingSingleVoters.length})
						</h4>
						<div className={styles.tags}>
							{missingSingleVoters.map((person, idx) => (
								<span key={`${person.id}-${idx}`} className={styles.tag}>
									{person.name}
									{person.club && person.club !== "—"
										? ` (${person.club})`
										: ""}
								</span>
							))}
						</div>
					</div>
				)}
			</div>
		);
	};

	/* ─── Batch — wyniki i lista głosujących per pytanie (po zakończeniu) ─── */
	const renderBatchResults = () => {
		const results = vote.resultsPerQuestion || vote.questions || [];
		if (!results.length) {
			return <p className={styles.muted}>Brak danych o pytaniach.</p>;
		}

		return (
			<div className={styles.batchList}>
				{results.map((q, idx) => {
					const qVoters =
						!isAnonymous && isFinished
							? getQuestionVoters(vote, { ...q, index: idx })
							: [];
					const votedVoters = qVoters.filter((v) => v.vote != null);
					const missingVoters = qVoters.filter((v) => v.vote == null);

					const qFor =
						q.votesFor ?? votedVoters.filter((v) => v.vote === "for").length;
					const qAgainst =
						q.votesAgainst ??
						votedVoters.filter((v) => v.vote === "against").length;
					const qAbstain =
						q.abstained ??
						votedVoters.filter((v) => v.vote === "abstain").length;
					const qTotal = qFor + qAgainst + qAbstain;

					const qForPct = qTotal ? Math.round((qFor / qTotal) * 100) : 0;
					const qAgainstPct = qTotal
						? Math.round((qAgainst / qTotal) * 100)
						: 0;
					const qAbstainPct = qTotal
						? Math.round((qAbstain / qTotal) * 100)
						: 0;

					let qResult = q.outcome;
					if (!qResult) {
						if (qFor > qAgainst) qResult = "passed";
						else if (qFor < qAgainst) qResult = "rejected";
						else qResult = "tie";
					}

					const matchedAgendaQ = questionsInOrder[idx] || null;

					return (
						<article
							key={q.id || q.questionId || idx}
							className={styles.batchItem}
						>
							<header className={styles.batchHead}>
								<span className={styles.batchIdx}>
									{String(idx + 1).padStart(2, "0")}
								</span>
								<div className={styles.batchHeadBody}>
									<p className={styles.batchText}>
										{q.text ||
											q.questionText ||
											matchedAgendaQ?.text ||
											`Pytanie ${idx + 1}`}
									</p>
									{q.linkedItemType === "resolution" && (
										<p className={styles.batchLink}>
											Powiązanie: uchwała #{q.linkedItemId}
										</p>
									)}
									{q.linkedItemType === "amendment" && (
										<p className={styles.batchLink}>
											Powiązanie: poprawka #{q.linkedItemId}
											{q.resolutionId && ` (uchwała #${q.resolutionId})`}
										</p>
									)}
								</div>
								<span
									className={`${styles.pill} ${
										qResult === "passed"
											? styles["pill--ok"]
											: qResult === "rejected"
												? styles["pill--bad"]
												: styles["pill--neutral"]
									}`}
								>
									{qResult === "passed" && "Przyjęta"}
									{qResult === "rejected" && "Odrzucona"}
									{qResult === "tie" && "Remis"}
								</span>
							</header>

							<div className={styles.bars}>
								<div className={styles.barRow}>
									<span className={styles.barLabel}>
										<Check size={12} /> ZA
									</span>
									<div className={styles.barTrack}>
										<div
											className={`${styles.barFill} ${styles.barFor}`}
											style={{ width: `${qForPct}%` }}
										/>
									</div>
									<span className={styles.barCount}>
										{qFor} ({qForPct}%)
									</span>
								</div>
								<div className={styles.barRow}>
									<span className={styles.barLabel}>
										<X size={12} /> PRZECIW
									</span>
									<div className={styles.barTrack}>
										<div
											className={`${styles.barFill} ${styles.barAgainst}`}
											style={{ width: `${qAgainstPct}%` }}
										/>
									</div>
									<span className={styles.barCount}>
										{qAgainst} ({qAgainstPct}%)
									</span>
								</div>
								<div className={styles.barRow}>
									<span className={styles.barLabel}>
										<Minus size={12} /> WSTRZYMANIE
									</span>
									<div className={styles.barTrack}>
										<div
											className={`${styles.barFill} ${styles.barAbstain}`}
											style={{ width: `${qAbstainPct}%` }}
										/>
									</div>
									<span className={styles.barCount}>
										{qAbstain} ({qAbstainPct}%)
									</span>
								</div>
							</div>

							{isFinished && isAnonymous && (
								<div className={styles.note}>
									<Lock size={16} />
									<span>
										Głosowanie było niejawne — lista głosujących nie jest
										dostępna.
									</span>
								</div>
							)}

							{isFinished && !isAnonymous && (
								<div className={styles.votersSection}>
									<h4 className={styles.subTitle}>
										Kto jak zagłosował — {votedVoters.length}{" "}
										{votedVoters.length === 1 ? "osoba" : "osób"}
										{missingVoters.length > 0 &&
											` (${missingVoters.length} bez głosu)`}
									</h4>

									<VotersTable
										voters={votedVoters.length > 0 ? votedVoters : qVoters}
										customOptions={matchedAgendaQ?.options || []}
										emptyMessage="Brak oddanych głosów lub szczegółów dla tego pytania."
									/>

									{missingVoters.length > 0 && (
										<p className={styles.muted}>
											{missingVoters.length}{" "}
											{missingVoters.length === 1
												? "osoba nie oddała"
												: "osób nie oddało"}{" "}
											głosu na to pytanie:{" "}
											{missingVoters
												.map((m) =>
													m.club && m.club !== "—"
														? `${m.name} (${m.club})`
														: m.name,
												)
												.join(", ")}
											.
										</p>
									)}
								</div>
							)}
						</article>
					);
				})}
			</div>
		);
	};

	return (
		<div className={styles.page}>
			{error && (
				<div className={styles.error} role="alert">
					{error}
				</div>
			)}

			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>Parlament Młodych RP · Głosowanie</p>
					<div className={styles.meta}>
						<span className={styles.metaCategory}>
							{categoryTranslations[vote.category] || vote.category}
						</span>
						<span className={styles.metaText}>
							· {isAnonymous ? "Głosowanie niejawne" : "Głosowanie jawne"}
						</span>
						{isBatch && (
							<span className={styles.metaText}>
								· {vote.questions?.length || 0} pytań
							</span>
						)}
						<StatusPill vote={vote} />
					</div>
					<h1 className={styles.title}>{vote.title}</h1>
					{vote.description && (
						<p className={styles.description}>{vote.description}</p>
					)}
				</div>

				{canDelete && (
					<div className={styles.topbarActions}>
						<button
							type="button"
							className={styles.btnDanger}
							disabled={deleting}
							onClick={handleDelete}
						>
							<Trash2 size={14} />
							{deleting ? "Usuwanie…" : "Usuń głosowanie"}
						</button>
					</div>
				)}
			</header>

			<section className={styles.infoGrid}>
				<div className={styles.infoCell}>
					<span className={styles.infoLabel}>Start</span>
					<span className={styles.infoValue}>
						{formatDateTime(vote.startTime)}
					</span>
				</div>
				<div className={styles.infoCell}>
					<span className={styles.infoLabel}>Koniec</span>
					<span className={styles.infoValue}>
						{formatDateTime(vote.endTime)}
					</span>
				</div>
				<div className={styles.infoCell}>
					<span className={styles.infoLabel}>Autor</span>
					<span className={styles.infoValue}>
						{vote.createdBy || "Nieznany"}
					</span>
				</div>
				<div className={styles.infoCell}>
					<span className={styles.infoLabel}>
						{isBatch ? "Liczba pytań" : "Liczba głosów"}
					</span>
					<span className={styles.infoValue}>
						{isBatch ? vote.questions?.length || 0 : totalVotes}
					</span>
				</div>
			</section>

			<section className={styles.section}>
				<h2 className={styles.sectionTitle}>Uprawnieni do głosowania</h2>
				<p className={styles.sectionText}>{recipientsLabel}</p>

				{recipientsDetails?.type === "all" && (
					<p className={styles.sectionText}>
						Wszyscy członkowie Parlamentu Młodych RP.
					</p>
				)}

				{recipientsDetails?.type === "session_present" && (
					<p className={styles.sectionText}>
						Osoby obecne na posiedzeniu
						{typeof recipientsDetails.count === "number"
							? ` (${recipientsDetails.count} uprawnionych)`
							: "."}
					</p>
				)}

				{recipientsDetails?.type === "groups" && recipientsDetails.data && (
					<div className={styles.tags}>
						{recipientsDetails.data.map((group, index) => (
							<span key={group.id ?? index} className={styles.tag}>
								{group.name || `Grupa ${group.id}`}
							</span>
						))}
					</div>
				)}

				{recipientsDetails?.type === "members" && recipientsDetails.data && (
					<div className={styles.tags}>
						{recipientsDetails.data.map((member, index) => (
							<span key={member.id ?? index} className={styles.tag}>
								{member.name || `Członek ${member.id}`}
							</span>
						))}
					</div>
				)}
			</section>

			{!isAnonymous && (
				<section className={styles.section}>
					<h2 className={styles.sectionTitle}>
						Porządek pytań i opcji (głosowanie jawne)
					</h2>
					<p className={styles.sectionText}>
						{isFinished
							? "Głosowanie jawne zostało zakończone — poniżej porządek pytań i opcji oraz pełne zestawienie głosów."
							: "Pytania i opcje prezentowane są w kolejności, w jakiej będą głosowane."}
					</p>

					<ol className={styles.agendaList}>
						{questionsInOrder.map((q) => (
							<li key={q.id} className={styles.agendaItem}>
								<div className={styles.agendaHead}>
									<span className={styles.batchIdx}>{q.number}</span>
									<div className={styles.batchHeadBody}>
										<p className={styles.batchText}>{q.text}</p>
										{q.linkedTitle && (
											<p className={styles.batchLink}>
												{q.linkedItemType === "resolution"
													? "Uchwała: "
													: q.linkedItemType === "amendment"
														? "Poprawka: "
														: "Powiązanie: "}
												{q.linkedTitle}
											</p>
										)}
										{q.linkedItemType === "resolution" && (
											<p className={styles.batchLink}>
												Powiązanie: uchwała #{q.linkedItemId}
											</p>
										)}
										{q.linkedItemType === "amendment" && (
											<p className={styles.batchLink}>
												Powiązanie: poprawka #{q.linkedItemId}
												{q.resolutionId ? ` (uchwała #${q.resolutionId})` : ""}
											</p>
										)}
									</div>
								</div>

								<div className={styles.agendaOptions}>
									{q.options.map((opt) => (
										<span key={opt.id} className={styles.optionChip}>
											<span className={styles.optionOrder}>{opt.order}.</span>
											<span>{opt.label}</span>
										</span>
									))}
								</div>
							</li>
						))}
					</ol>
				</section>
			)}

			{!isBatch && isFinished && (
				<section className={styles.section}>
					<h2 className={styles.sectionTitle}>Wyniki głosowania</h2>

					<div className={styles.bars}>
						<div className={styles.barRow}>
							<span className={styles.barLabel}>
								<Check size={12} /> ZA
							</span>
							<div className={styles.barTrack}>
								<div
									className={`${styles.barFill} ${styles.barFor}`}
									style={{ width: `${forPct}%` }}
								/>
							</div>
							<span className={styles.barCount}>
								{votesFor} ({forPct}%)
							</span>
						</div>
						<div className={styles.barRow}>
							<span className={styles.barLabel}>
								<X size={12} /> PRZECIW
							</span>
							<div className={styles.barTrack}>
								<div
									className={`${styles.barFill} ${styles.barAgainst}`}
									style={{ width: `${againstPct}%` }}
								/>
							</div>
							<span className={styles.barCount}>
								{votesAgainst} ({againstPct}%)
							</span>
						</div>
						<div className={styles.barRow}>
							<span className={styles.barLabel}>
								<Minus size={12} /> WSTRZYMANIE
							</span>
							<div className={styles.barTrack}>
								<div
									className={`${styles.barFill} ${styles.barAbstain}`}
									style={{ width: `${abstainPct}%` }}
								/>
							</div>
							<span className={styles.barCount}>
								{abstained} ({abstainPct}%)
							</span>
						</div>
					</div>

					<p className={styles.result}>
						{result === "passed" && "Głosowanie przyjęte"}
						{result === "rejected" && "Głosowanie odrzucone"}
						{result === "tie" && "Remis"}
					</p>

					<div className={styles.statsRow}>
						<div className={styles.statCell}>
							<span className={styles.infoLabel}>Frekwencja</span>
							<span className={styles.infoValue}>
								{vote.totalEligible > 0
									? Math.round((totalVotes / vote.totalEligible) * 100)
									: 0}
								%
							</span>
						</div>
						<div className={styles.statCell}>
							<span className={styles.infoLabel}>Twój głos</span>
							<span className={styles.infoValue}>
								{vote.hasVoted
									? formatVote(vote.myVote, questionsInOrder[0]?.options || [])
									: "Nie głosowałeś"}
							</span>
						</div>
					</div>

					{renderVotersList()}
				</section>
			)}

			{isBatch && isFinished && (
				<section className={styles.section}>
					<h2 className={styles.sectionTitle}>Wyniki głosowania</h2>
					<p className={styles.sectionText}>
						Głosowanie zbiorcze — {vote.questions?.length || 0} pytań, każde
						głosowane niezależnie.
					</p>
					{renderBatchResults()}
				</section>
			)}

			{isBatch && statusClass === "active" && (
				<section className={styles.section}>
					<div className={styles.note}>
						<Lock size={16} />
						<span>
							Wyniki głosowania zbiorczego są dostępne dopiero po jego
							zakończeniu.
						</span>
					</div>
				</section>
			)}

			{statusClass === "upcoming" && (
				<section className={styles.section}>
					<p className={styles.sectionText}>
						Głosowanie jeszcze się nie rozpoczęło. Rozpocznie się:{" "}
						<strong>{formatDateTime(vote.startTime)}</strong>
					</p>
				</section>
			)}

			{statusClass === "archived" && (
				<section className={styles.section}>
					<p className={styles.sectionText}>
						To głosowanie zostało zarchiwizowane.
					</p>
				</section>
			)}
		</div>
	);
}
