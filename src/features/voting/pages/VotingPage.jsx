import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import styles from "./VotingPage.module.css";

function parseTimestamp(raw) {
	if (raw == null || raw === "") return null;
	if (typeof raw === "number") {
		return Number.isFinite(raw) && raw > 0 ? raw : null;
	}
	const ts = new Date(raw).getTime();
	return Number.isNaN(ts) || ts <= 0 ? null : ts;
}

function formatTime(sec) {
	if (sec <= 0) return "0s";
	if (sec < 60) return `${sec}s`;

	const min = Math.floor(sec / 60);
	const s = sec % 60;
	if (min < 60) return s ? `${min} min ${s}s` : `${min} min`;

	const h = Math.floor(min / 60);
	const m = min % 60;
	return m ? `${h}h ${m}min` : `${h}h`;
}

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

function formatVote(v) {
	const code = normalizeVoteCode(v);
	switch (code) {
		case "for":
			return "ZA";
		case "against":
			return "PRZECIW";
		case "abstain":
			return "WSTRZYMANIE";
		default:
			return code ? String(v) : "BRAK";
	}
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

	return {
		id,
		name,
		club,
		vote: normalizeVoteCode(rawVote),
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
function getEligibleCount(vote, fallbackTotal = 0) {
	if (!vote) return fallbackTotal > 0 ? fallbackTotal : null;

	const numericCandidates = [
		vote.totalEligible,
		vote.total_eligible,
		vote.eligibleCount,
		vote.eligible_count,
		vote.recipientsCount,
		vote.recipients_count,
		vote.allowedVotersCount,
		vote.expectedVoters,
	];

	for (const val of numericCandidates) {
		if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
			return val;
		}
	}

	const arrayCandidates = [
		vote.eligibleUsers,
		vote.eligible_users,
		vote.eligibleVoters,
		vote.recipients,
		vote.selectedMembers,
	];

	for (const arr of arrayCandidates) {
		if (Array.isArray(arr) && arr.length > 0) {
			return arr.length;
		}
	}

	return fallbackTotal > 0 ? fallbackTotal : null;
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

function getCategoryLabel(category) {
	const labels = {
		resolution: "Uchwała",
		amendment: "Poprawka",
		law: "Ustawa",
		budget: "Budżet",
		committee: "Komisja",
		other: "Inne",
	};
	return labels[category] || category || "Nieznana";
}

function getApplicantLabel(applicant) {
	const labels = {
		marshal: "Marszałek Parlamentu",
		presidium: "Prezydium Parlamentu",
		group_15: "Grupa 15 posłów",
		individual: "Pojedynczy poseł",
	};
	return labels[applicant] || applicant || "Nieznany";
}

function getStatusLabel(status) {
	const statusMap = {
		pending: "Oczekująca",
		upcoming: "Oczekująca",
		accepted: "Przyjęta",
		rejected: "Odrzucona",
		withdrawn: "Wycofana",
		active: "Aktywne",
		inactive: "Nieaktywna",
		finished: "Zakończone",
		closed: "Zakończone",
		archived: "Zarchiwizowane",
	};
	return statusMap[status] || status || "Nieznany";
}

function formatDateTime(raw) {
	const ts = parseTimestamp(raw);
	if (!ts) return "Brak daty";
	return new Date(ts).toLocaleString("pl-PL", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function parseJsonResponse(rawText) {
	if (!rawText) return {};
	try {
		return JSON.parse(rawText);
	} catch {
		return { message: rawText };
	}
}

function VotersTable({ voters, emptyMessage }) {
	if (!voters || voters.length === 0) {
		return (
			<p className={styles.muted}>
				{emptyMessage || "Brak danych o tym, kto jak zagłosował."}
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
								<span
									className={`${styles.choiceTag} ${
										voter.vote === "for"
											? styles.choiceTagFor
											: voter.vote === "against"
												? styles.choiceTagAgainst
												: voter.vote === "abstain"
													? styles.choiceTagAbstain
													: styles.choiceTagNone
									}`}
								>
									{formatVote(voter.vote)}
								</span>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export default function VotingPage() {
	const { id } = useParams();
	const navigate = useNavigate();

	const [vote, setVote] = useState(null);
	const [loading, setLoading] = useState(true);
	const [now, setNow] = useState(() => Date.now());
	const [error, setError] = useState("");
	const [notFound, setNotFound] = useState(false);

	// SINGLE – wybrany głos przed potwierdzeniem
	const [pendingVote, setPendingVote] = useState(null);
	const [submitting, setSubmitting] = useState(false);

	// BATCH – mapa questionId -> "for" | "against" | "abstain"
	const [batchAnswers, setBatchAnswers] = useState({});
	const [showBatchConfirm, setShowBatchConfirm] = useState(false);

	// Powiązane obiekty (uchwała / poprawka)
	const [linkedItems, setLinkedItems] = useState({});

	const token = localStorage.getItem("token");

	const fetchLinkedItem = useCallback(
		async (itemType, itemId) => {
			if (!itemType || itemType === "none" || !itemId) return null;
			let endpoint = "";
			if (itemType === "resolution") endpoint = `/api/resolutions/${itemId}`;
			else if (itemType === "amendment") endpoint = `/api/amendments/${itemId}`;
			if (!endpoint) return null;

			try {
				const res = await fetch(endpoint, {
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				});
				if (!res.ok) return null;
				const linkedData = await res.json().catch(() => null);
				return linkedData?.data || linkedData || null;
			} catch {
				return null;
			}
		},
		[token],
	);

	// Pierwsze pobranie głosowania oraz powiązanych uchwał/poprawek
	useEffect(() => {
		let cancelled = false;

		async function loadInitial() {
			setLoading(true);
			setError("");
			setNotFound(false);
			setLinkedItems({});

			try {
				const response = await fetch(`/api/votings/${id}`, {
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				});
				const raw = await response.text();
				const data = parseJsonResponse(raw);

				if (!response.ok) {
					if (response.status === 404) {
						if (!cancelled) {
							setNotFound(true);
							setError(data.message || "Nie znaleziono głosowania");
						}
						return;
					}
					throw new Error(data.message || "Nie udało się pobrać głosowania");
				}

				if (cancelled) return;
				const votingObj =
					data?.voting && typeof data.voting === "object" ? data.voting : data;
				setVote(votingObj);

				if (
					votingObj.votingMode !== "batch" &&
					votingObj.linkedItemType &&
					votingObj.linkedItemType !== "none" &&
					votingObj.linkedItemId
				) {
					const singleLinked = await fetchLinkedItem(
						votingObj.linkedItemType,
						votingObj.linkedItemId,
					);
					if (!cancelled && singleLinked) {
						setLinkedItems({ __single: singleLinked });
					}
				} else if (
					votingObj.votingMode === "batch" &&
					Array.isArray(votingObj.questions)
				) {
					const entries = await Promise.all(
						votingObj.questions.map(async (q) => {
							const item = await fetchLinkedItem(
								q.linkedItemType,
								q.linkedItemId,
							);
							return item ? [q.id, item] : null;
						}),
					);
					if (!cancelled) {
						const nextMap = {};
						for (const entry of entries) {
							if (entry) nextMap[entry[0]] = entry[1];
						}
						setLinkedItems(nextMap);
					}
				}
			} catch (err) {
				if (!cancelled) {
					setError(err.message || "Błąd ładowania głosowania");
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		}

		if (id) loadInitial();
		return () => {
			cancelled = true;
		};
	}, [id, token, fetchLinkedItem]);

	// Zegar odliczający co sekundę
	useEffect(() => {
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, []);

	// Polling stanu głosowania (zatrzymuje się przy 404 lub zakończeniu)
	useEffect(() => {
		if (!id || notFound) return;

		const interval = setInterval(async () => {
			try {
				const response = await fetch(`/api/votings/${id}`, {
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				});
				if (response.status === 404) {
					setNotFound(true);
					return;
				}
				if (!response.ok) return;

				const rawData = await response.json().catch(() => null);
				const data =
					rawData?.voting && typeof rawData.voting === "object"
						? rawData.voting
						: rawData;
				if (!data) return;

				setVote((prev) => {
					if (!prev) return data;
					return {
						...prev,
						...data,
						title: data.title || prev.title,
						description: data.description ?? prev.description,
						startTime: data.startTime ?? data.start_time ?? prev.startTime,
						endTime: data.endTime ?? data.end_time ?? prev.endTime,
						hasVoted: prev.hasVoted || data.hasVoted,
						myVote: prev.myVote ?? data.myVote,
						myAnswers: prev.myAnswers ?? data.myAnswers,
					};
				});

				if (data.status === "finished" || data.status === "archived") {
					setPendingVote(null);
					setShowBatchConfirm(false);
				}
			} catch {
				// ignoruj chwilowe błędy sieci
			}
		}, 2000);

		return () => clearInterval(interval);
	}, [id, token, notFound]);

	// SINGLE – potwierdzenie głosu
	async function confirmVote() {
		if (!pendingVote || submitting) return;
		setSubmitting(true);
		setError("");

		try {
			const response = await fetch(`/api/votings/${id}/vote`, {
				method: "POST",
				headers: {
					...(token ? { Authorization: `Bearer ${token}` } : {}),
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ vote: pendingVote }),
			});

			const raw = await response.text();
			const data = parseJsonResponse(raw);

			if (!response.ok) {
				if (response.status === 403 || response.status === 400) {
					setPendingVote(null);
					setError(data.message || "Głosowanie zostało zakończone");
					const refresh = await fetch(`/api/votings/${id}`, {
						headers: token ? { Authorization: `Bearer ${token}` } : {},
					});
					if (refresh.ok) {
						const refData = await refresh.json().catch(() => null);
						if (refData) {
							setVote(refData?.voting || refData);
						}
					}
					return;
				}
				throw new Error(data.message || "Nie udało się oddać głosu");
			}

			setVote((prev) => ({
				...prev,
				hasVoted: true,
				myVote: data.vote ?? pendingVote,
			}));
			setPendingVote(null);
		} catch (err) {
			setError(err.message);
		} finally {
			setSubmitting(false);
		}
	}

	// BATCH – wybór / odznaczenie odpowiedzi dla pytania
	function setAnswer(questionId, value) {
		setBatchAnswers((prev) => {
			if (prev[questionId] === value) {
				const copy = { ...prev };
				delete copy[questionId];
				return copy;
			}
			return { ...prev, [questionId]: value };
		});
	}

	const batchSummary = useMemo(() => {
		const total = vote?.questions?.length || 0;
		const done = Object.keys(batchAnswers).length;
		const complete =
			total > 0 && vote.questions.every((q) => Boolean(batchAnswers[q.id]));
		return { done, total, complete };
	}, [vote, batchAnswers]);

	// BATCH – potwierdzenie wszystkich głosów
	async function confirmBatchVote() {
		if (!batchSummary.complete || submitting) return;
		setSubmitting(true);
		setError("");

		try {
			const answers = Object.entries(batchAnswers).map(
				([questionId, voteValue]) => ({
					questionId,
					vote: voteValue,
				}),
			);

			const response = await fetch(`/api/votings/${id}/vote`, {
				method: "POST",
				headers: {
					...(token ? { Authorization: `Bearer ${token}` } : {}),
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ answers }),
			});

			const raw = await response.text();
			const data = parseJsonResponse(raw);

			if (!response.ok) {
				if (response.status === 403 || response.status === 400) {
					setShowBatchConfirm(false);
					setError(data.message || "Głosowanie zostało zakończone");
					const refresh = await fetch(`/api/votings/${id}`, {
						headers: token ? { Authorization: `Bearer ${token}` } : {},
					});
					if (refresh.ok) {
						const refData = await refresh.json().catch(() => null);
						if (refData) {
							setVote(refData?.voting || refData);
						}
					}
					return;
				}
				throw new Error(data.message || "Nie udało się oddać głosów");
			}

			setVote((prev) => ({
				...prev,
				hasVoted: true,
				myAnswers: data.answers || answers,
			}));
			setShowBatchConfirm(false);
		} catch (err) {
			setError(err.message);
		} finally {
			setSubmitting(false);
		}
	}

	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie głosowania…</p>
			</div>
		);
	}

	if (!vote) {
		return (
			<div className={styles.page}>
				<div className={styles.error} role="alert">
					{error || "Nie udało się załadować głosowania."}
				</div>
			</div>
		);
	}

	const rawStart = vote.startTime ?? vote.start_time ?? vote.startsAt ?? null;
	const rawEnd = vote.endTime ?? vote.end_time ?? vote.endsAt ?? null;

	const startTs = parseTimestamp(rawStart);
	const endTs = parseTimestamp(rawEnd);

	const hasStartTime = startTs !== null;
	const hasEndTime = endTs !== null;

	const isFinishedByStatus =
		vote.status === "finished" ||
		vote.status === "closed" ||
		vote.status === "archived" ||
		vote.isFinished === true;

	const isFinished = isFinishedByStatus || (hasEndTime && now >= endTs);

	const isActive =
		!isFinished &&
		(vote.status === "active" ||
			vote.isActive === true ||
			(hasEndTime && now < endTs && (!hasStartTime || now >= startTs)));

	const isUpcoming = !isFinished && !isActive && hasStartTime && now < startTs;

	const isBatch = vote.votingMode === "batch";
	const isAnonymous = isVoteAnonymous(vote);

	const remainingSec = hasEndTime
		? Math.max(0, Math.floor((endTs - now) / 1000))
		: 0;

	const votingTitle =
		vote.title || vote.name || vote.subject || `Głosowanie #${vote.id}`;
	const categoryLabel = getCategoryLabel(vote.category);
	const statusLabel = isActive
		? "Aktywne"
		: isFinished
			? "Zakończone"
			: getStatusLabel(vote.status);
	const linkedItem = linkedItems.__single || null;

	const pillClass = isActive
		? styles.pillWarn
		: isFinished
			? styles.pillOk
			: styles.pillNeutral;
	const pillText = isActive ? "Trwa" : isFinished ? "Zakończone" : "Oczekuje";

	const choiceTagClass = (val) => {
		const code = normalizeVoteCode(val);
		if (code === "for") return styles.choiceTagFor;
		if (code === "against") return styles.choiceTagAgainst;
		if (code === "abstain") return styles.choiceTagAbstain;
		return styles.choiceTagNone;
	};

	const singleVoters = isFinished && !isAnonymous ? getSingleVoters(vote) : [];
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

	const outcomeLabel =
		votesFor > votesAgainst
			? "Przyjęte"
			: votesFor < votesAgainst
				? "Odrzucone"
				: "Remis";

	const batchQuestions = Array.isArray(vote.resultsPerQuestion)
		? vote.resultsPerQuestion
		: Array.isArray(vote.questions)
			? vote.questions
			: [];
	const votersCount =
		castSingleVoters.length > 0 ? castSingleVoters.length : totalVotes;

	const eligibleCount = getEligibleCount(
		vote,
		singleVoters.length > 0 ? singleVoters.length : votersCount,
	);

	const turnoutPct =
		eligibleCount && eligibleCount > 0
			? Math.min(100, Math.round((votersCount / eligibleCount) * 100))
			: null;
	return (
		<>
			<div className={styles.page}>
				<header className={styles.topbar}>
					<div className={styles.topbarMain}>
						<p className={styles.eyebrow}>Parlament Młodych RP · Głosowanie</p>
						<h1 className={styles.title}>{votingTitle}</h1>
					</div>
					<div className={styles.topbarSide}>
						<span className={`${styles.pill} ${styles.pillNeutral}`}>
							{categoryLabel}
						</span>
						<span className={`${styles.pill} ${styles.pillNeutral}`}>
							{isAnonymous ? "Głosowanie niejawne" : "Głosowanie jawne"}
						</span>
						{isBatch && (
							<span className={`${styles.pill} ${styles.pillNeutral}`}>
								{batchSummary.total || batchQuestions.length} pytań
							</span>
						)}
						<span className={`${styles.pill} ${pillClass}`}>{pillText}</span>
					</div>
				</header>

				{error && (
					<div className={styles.error} role="alert">
						{error}
					</div>
				)}

				{isActive && hasEndTime && (
					<div className={styles.liveBanner} role="status">
						<span>
							Głosowanie jest <strong>aktywne</strong> — koniec za{" "}
							<strong>{formatTime(remainingSec)}</strong>
						</span>
					</div>
				)}

				{isActive && !hasEndTime && (
					<div className={styles.liveBanner} role="status">
						<span>
							Głosowanie jest <strong>aktywne</strong>
						</span>
					</div>
				)}

				{isUpcoming && (
					<div className={styles.infoBanner}>
						Głosowanie jeszcze się nie rozpoczęło ({formatDateTime(rawStart)}).
					</div>
				)}

				<section className={`${styles.card} ${styles.section}`}>
					{vote.description && (
						<div className={styles.sectionBlock}>
							<h2 className={styles.sectionTitle}>Opis</h2>
							<p className={styles.desc}>{vote.description}</p>
						</div>
					)}

					<dl className={styles.metaGrid}>
						<div className={styles.metaBox}>
							<dt className={styles.fieldLabel}>Kategoria</dt>
							<dd className={styles.metaValue}>{categoryLabel}</dd>
						</div>
						<div className={styles.metaBox}>
							<dt className={styles.fieldLabel}>Status</dt>
							<dd className={styles.metaValue}>{statusLabel}</dd>
						</div>
						{vote.applicant && (
							<div className={styles.metaBox}>
								<dt className={styles.fieldLabel}>Wnioskodawca</dt>
								<dd className={styles.metaValue}>
									{getApplicantLabel(vote.applicant)}
								</dd>
							</div>
						)}
						<div className={styles.metaBox}>
							<dt className={styles.fieldLabel}>Rozpoczęcie</dt>
							<dd className={styles.metaValue}>{formatDateTime(rawStart)}</dd>
						</div>
						<div className={styles.metaBox}>
							<dt className={styles.fieldLabel}>Zakończenie</dt>
							<dd className={styles.metaValue}>{formatDateTime(rawEnd)}</dd>
						</div>
					</dl>

					{!isBatch && linkedItem && (
						<div className={styles.linkedSection}>
							<div className={styles.sectionHeader}>
								<h2 className={styles.sectionTitle}>Powiązany dokument</h2>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{vote.linkedItemType === "resolution"
										? "Uchwała"
										: "Poprawka"}
								</span>
							</div>

							<article className={styles.linkedCard}>
								<div className={styles.linkedTop}>
									<h3 className={styles.linkedTitle}>{linkedItem.title}</h3>
									{linkedItem.status && (
										<span className={styles.linkedMetaText}>
											{getStatusLabel(linkedItem.status)}
										</span>
									)}
								</div>

								{(linkedItem.content ||
									linkedItem.description ||
									linkedItem.preamble) && (
									<p className={styles.desc}>
										{linkedItem.content ||
											linkedItem.description ||
											linkedItem.preamble}
									</p>
								)}

								<div className={styles.linkedFooter}>
									<div className={styles.linkedMetaRow}>
										{linkedItem.author && (
											<span>Autor: {linkedItem.author}</span>
										)}
										{linkedItem.createdAt && (
											<span>
												Data:{" "}
												{new Date(linkedItem.createdAt).toLocaleDateString(
													"pl-PL",
												)}
											</span>
										)}
									</div>

									<button
										type="button"
										className={`${styles.btn} ${styles.btnGhost}`}
										onClick={() => {
											if (vote.linkedItemType === "resolution") {
												navigate(`/${linkedItem.slug}`);
											} else if (vote.linkedItemType === "amendment") {
												const resolutionSlug =
													linkedItem.resolution?.slug ||
													linkedItem.resolutionId;
												navigate(
													`/${resolutionSlug}/poprawka/${linkedItem.id}`,
												);
											}
										}}
									>
										Zobacz dokument →
									</button>
								</div>
							</article>
						</div>
					)}

					{!isBatch &&
						(!vote.linkedItemType || vote.linkedItemType === "none") && (
							<p className={styles.noLink}>
								Brak powiązania z uchwałą lub poprawką.
							</p>
						)}
				</section>

				{/* SINGLE – oddawanie głosu */}
				{isActive && !isBatch && (
					<section className={`${styles.card} ${styles.section}`}>
						<div className={styles.sectionHeader}>
							<h2 className={styles.sectionTitle}>Twój głos</h2>
						</div>

						{vote.hasVoted ? (
							<div className={styles.votedBox}>
								<span>Twój oddany głos:</span>
								<strong
									className={`${styles.choiceTag} ${choiceTagClass(vote.myVote)}`}
								>
									{formatVote(vote.myVote)}
								</strong>
							</div>
						) : (
							<div className={styles.choiceGrid}>
								<button
									type="button"
									className={`${styles.choiceBtn} ${styles.choiceFor}`}
									onClick={() => setPendingVote("for")}
								>
									ZA
								</button>
								<button
									type="button"
									className={`${styles.choiceBtn} ${styles.choiceAgainst}`}
									onClick={() => setPendingVote("against")}
								>
									PRZECIW
								</button>
								<button
									type="button"
									className={`${styles.choiceBtn} ${styles.choiceAbstain}`}
									onClick={() => setPendingVote("abstain")}
								>
									WSTRZYMANIE
								</button>
							</div>
						)}
					</section>
				)}

				{/* BATCH – głosowanie pakietowe */}
				{isActive && isBatch && (
					<section className={`${styles.card} ${styles.section}`}>
						<div className={styles.sectionHeader}>
							<h2 className={styles.sectionTitle}>Twój głos</h2>
							<span className={styles.statusTabCount}>
								{batchSummary.done} / {batchSummary.total} pytań
							</span>
						</div>

						{vote.hasVoted ? (
							<div className={styles.sectionBlock}>
								<p className={styles.desc}>
									Twój głos na pytania w tym pakiecie został zapisany:
								</p>
								<ol className={styles.summaryList}>
									{vote.questions.map((q, idx) => {
										const myAnswer =
											vote.myAnswers?.find(
												(a) => String(a.questionId) === String(q.id),
											)?.vote || null;
										return (
											<li key={q.id} className={styles.summaryItem}>
												<span className={styles.itemIndex}>{idx + 1}.</span>
												<span className={styles.summaryText}>{q.text}</span>
												<span
													className={`${styles.choiceTag} ${choiceTagClass(myAnswer)}`}
												>
													{formatVote(myAnswer)}
												</span>
											</li>
										);
									})}
								</ol>
							</div>
						) : (
							<>
								<ol className={styles.questionsList}>
									{vote.questions.map((q, idx) => {
										const answer = batchAnswers[q.id];
										const linked = linkedItems[q.id];

										return (
											<li key={q.id} className={styles.questionItem}>
												<div className={styles.questionHead}>
													<span className={styles.itemIndex}>{idx + 1}.</span>
													<span className={styles.questionTitle}>{q.text}</span>
												</div>

												{linked && (
													<div className={styles.questionLinked}>
														<span className={styles.itemCategory}>
															{q.linkedItemType === "resolution"
																? "Uchwała"
																: "Poprawka"}
														</span>
														<span className={styles.linkedMetaText}>
															{linked.title ||
																linked.content?.slice(0, 90) ||
																`#${q.linkedItemId}`}
														</span>
													</div>
												)}

												<div className={styles.choiceGridCompact}>
													<button
														type="button"
														className={`${styles.choiceBtn} ${styles.choiceFor} ${
															answer === "for" ? styles.choiceSelected : ""
														}`}
														aria-pressed={answer === "for"}
														onClick={() => setAnswer(q.id, "for")}
													>
														ZA
													</button>
													<button
														type="button"
														className={`${styles.choiceBtn} ${styles.choiceAgainst} ${
															answer === "against" ? styles.choiceSelected : ""
														}`}
														aria-pressed={answer === "against"}
														onClick={() => setAnswer(q.id, "against")}
													>
														PRZECIW
													</button>
													<button
														type="button"
														className={`${styles.choiceBtn} ${styles.choiceAbstain} ${
															answer === "abstain" ? styles.choiceSelected : ""
														}`}
														aria-pressed={answer === "abstain"}
														onClick={() => setAnswer(q.id, "abstain")}
													>
														WSTRZYMANIE
													</button>
												</div>
											</li>
										);
									})}
								</ol>

								<div className={styles.batchActions}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										disabled={!batchSummary.complete}
										onClick={() => setShowBatchConfirm(true)}
									>
										{batchSummary.complete
											? "Zatwierdź wszystkie głosy"
											: `Uzupełnij wszystkie pytania (${batchSummary.done}/${batchSummary.total})`}
									</button>
								</div>
							</>
						)}
					</section>
				)}

				{isFinished && !isBatch && (
					<>
						<section className={`${styles.card} ${styles.section}`}>
							<div className={styles.sectionHeader}>
								<h2 className={styles.sectionTitle}>
									Głosowanie zakończone — wyniki
								</h2>
								<span className={`${styles.pill} ${styles.pillOk}`}>
									{outcomeLabel}
								</span>
							</div>

							<dl className={styles.metaGrid}>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>ZA</dt>
									<dd className={styles.metaValue}>{votesFor}</dd>
								</div>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>PRZECIW</dt>
									<dd className={styles.metaValue}>{votesAgainst}</dd>
								</div>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>WSTRZYMANIE</dt>
									<dd className={styles.metaValue}>{abstained}</dd>
								</div>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>Łącznie głosów</dt>
									<dd className={styles.metaValue}>{totalVotes}</dd>
								</div>
							</dl>

							<dl className={`${styles.metaGrid} ${styles.turnoutGrid}`}>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>Uprawnionych</dt>
									<dd className={styles.metaValue}>
										{eligibleCount != null ? eligibleCount : "—"}
									</dd>
								</div>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>Głosujących</dt>
									<dd className={styles.metaValue}>
										{eligibleCount != null
											? `${votersCount} z ${eligibleCount}`
											: votersCount}
									</dd>
								</div>
								<div className={styles.metaBox}>
									<dt className={styles.fieldLabel}>Frekwencja</dt>
									<dd className={styles.metaValue}>
										{turnoutPct != null ? `${turnoutPct}%` : "—"}
									</dd>
								</div>
							</dl>
						</section>

						<section
							className={`${styles.card} ${styles.section} ${styles.votersCard}`}
						>
							<div className={styles.sectionHeader}>
								<div>
									<p className={styles.votersEyebrow}>Protokół głosowania</p>
									<h2 className={styles.sectionTitle}>Kto jak zagłosował</h2>
								</div>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{isAnonymous
										? "Głosowanie niejawne"
										: turnoutPct != null
											? `${votersCount}/${eligibleCount} (${turnoutPct}%)`
											: `${votersCount} głosujących`}
								</span>
							</div>

							{isAnonymous ? (
								<p className={styles.desc}>
									Głosowanie było niejawne — imienna lista głosów nie jest
									dostępna.
								</p>
							) : (
								<>
									<VotersTable
										voters={
											castSingleVoters.length > 0
												? castSingleVoters
												: singleVoters
										}
										emptyMessage="Brak szczegółów głosów poszczególnych osób w odpowiedzi z API."
									/>
									{missingSingleVoters.length > 0 && (
										<p className={styles.missingNote}>
											Bez głosu ({missingSingleVoters.length}):{" "}
											{missingSingleVoters
												.map((m) =>
													m.club && m.club !== "—"
														? `${m.name} (${m.club})`
														: m.name,
												)
												.join(", ")}
											.
										</p>
									)}
								</>
							)}
						</section>
					</>
				)}

				{isFinished && isBatch && (
					<>
						<section className={`${styles.card} ${styles.section}`}>
							<div className={styles.sectionHeader}>
								<h2 className={styles.sectionTitle}>
									Głosowanie zbiorcze zakończone — wyniki
								</h2>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{batchQuestions.length} pytań
								</span>
							</div>

							{batchQuestions.length === 0 ? (
								<p className={styles.muted}>Brak danych o pytaniach.</p>
							) : (
								<ol className={styles.questionsList}>
									{batchQuestions.map((q, idx) => {
										const qVoters = getQuestionVoters(vote, {
											...q,
											index: idx,
										});
										const votedList = qVoters.filter((v) => v.vote != null);
										const qFor =
											q.votesFor ??
											votedList.filter((v) => v.vote === "for").length;
										const qAgainst =
											q.votesAgainst ??
											votedList.filter((v) => v.vote === "against").length;
										const qAbstain =
											q.abstained ??
											votedList.filter((v) => v.vote === "abstain").length;
										const qCastCount =
											votedList.length > 0
												? votedList.length
												: qFor + qAgainst + qAbstain;
										const qEligible = getEligibleCount(
											vote,
											qVoters.length > 0 ? qVoters.length : qCastCount,
										);
										const qTurnout =
											qEligible && qEligible > 0
												? Math.min(
														100,
														Math.round((qCastCount / qEligible) * 100),
													)
												: null;

										return (
											<li
												key={q.id || q.questionId || idx}
												className={styles.questionItem}
											>
												<div className={styles.questionHead}>
													<span className={styles.itemIndex}>{idx + 1}.</span>
													<span className={styles.questionTitle}>
														{q.text || q.questionText || `Pytanie ${idx + 1}`}
													</span>
												</div>
												<p className={styles.desc}>
													ZA: <strong>{qFor}</strong> · PRZECIW:{" "}
													<strong>{qAgainst}</strong> · WSTRZYMANIE:{" "}
													<strong>{qAbstain}</strong>
												</p>
												<p className={styles.desc}>
													Uprawnionych: <strong>{qEligible ?? "—"}</strong> ·
													Głosujących: <strong>{qCastCount}</strong> ·
													Frekwencja:{" "}
													<strong>
														{qTurnout != null ? `${qTurnout}%` : "—"}
													</strong>
												</p>
											</li>
										);
									})}
								</ol>
							)}
						</section>

						<section
							className={`${styles.card} ${styles.section} ${styles.votersCard}`}
						>
							<div className={styles.sectionHeader}>
								<div>
									<p className={styles.votersEyebrow}>Protokół głosowania</p>
									<h2 className={styles.sectionTitle}>
										Kto jak zagłosował — według pytań
									</h2>
								</div>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{isAnonymous ? "Głosowanie niejawne" : "Głosowanie jawne"}
								</span>
							</div>

							{isAnonymous ? (
								<p className={styles.desc}>
									Głosowanie było niejawne — imienna lista głosów nie jest
									dostępna.
								</p>
							) : (
								<div className={styles.batchVotersList}>
									{batchQuestions.map((q, idx) => {
										const qVoters = getQuestionVoters(vote, {
											...q,
											index: idx,
										});
										const votedList = qVoters.filter((v) => v.vote != null);

										return (
											<div
												key={q.id || q.questionId || idx}
												className={styles.batchVoterBlock}
											>
												<div className={styles.questionHead}>
													<span className={styles.itemIndex}>{idx + 1}.</span>
													<span className={styles.questionTitle}>
														{q.text || q.questionText || `Pytanie ${idx + 1}`}
													</span>
												</div>
												<VotersTable
													voters={votedList.length > 0 ? votedList : qVoters}
													emptyMessage="Brak szczegółów głosów dla tego pytania."
												/>
											</div>
										);
									})}
								</div>
							)}
						</section>
					</>
				)}

				{isFinished && isBatch && (
					<>
						<section className={`${styles.card} ${styles.section}`}>
							<div className={styles.sectionHeader}>
								<h2 className={styles.sectionTitle}>
									Głosowanie zbiorcze zakończone — wyniki
								</h2>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{batchQuestions.length} pytań
								</span>
							</div>

							{batchQuestions.length === 0 ? (
								<p className={styles.muted}>Brak danych o pytaniach.</p>
							) : (
								<ol className={styles.questionsList}>
									{batchQuestions.map((q, idx) => {
										const qVoters = getQuestionVoters(vote, {
											...q,
											index: idx,
										});
										const votedList = qVoters.filter((v) => v.vote != null);
										const qFor =
											q.votesFor ??
											votedList.filter((v) => v.vote === "for").length;
										const qAgainst =
											q.votesAgainst ??
											votedList.filter((v) => v.vote === "against").length;
										const qAbstain =
											q.abstained ??
											votedList.filter((v) => v.vote === "abstain").length;

										return (
											<li
												key={q.id || q.questionId || idx}
												className={styles.questionItem}
											>
												<div className={styles.questionHead}>
													<span className={styles.itemIndex}>{idx + 1}.</span>
													<span className={styles.questionTitle}>
														{q.text || q.questionText || `Pytanie ${idx + 1}`}
													</span>
												</div>
												<p className={styles.desc}>
													ZA: <strong>{qFor}</strong> · PRZECIW:{" "}
													<strong>{qAgainst}</strong> · WSTRZYMANIE:{" "}
													<strong>{qAbstain}</strong>
												</p>
											</li>
										);
									})}
								</ol>
							)}
						</section>

						<section
							className={`${styles.card} ${styles.section} ${styles.votersCard}`}
						>
							<div className={styles.sectionHeader}>
								<div>
									<p className={styles.votersEyebrow}>Protokół głosowania</p>
									<h2 className={styles.sectionTitle}>
										Kto jak zagłosował — według pytań
									</h2>
								</div>
								<span className={`${styles.pill} ${styles.pillNeutral}`}>
									{isAnonymous ? "Głosowanie niejawne" : "Głosowanie jawne"}
								</span>
							</div>

							{isAnonymous ? (
								<p className={styles.desc}>
									Głosowanie było niejawne — imienna lista głosów nie jest
									dostępna.
								</p>
							) : (
								<div className={styles.batchVotersList}>
									{batchQuestions.map((q, idx) => {
										const qVoters = getQuestionVoters(vote, {
											...q,
											index: idx,
										});
										const votedList = qVoters.filter((v) => v.vote != null);

										return (
											<div
												key={q.id || q.questionId || idx}
												className={styles.batchVoterBlock}
											>
												<div className={styles.questionHead}>
													<span className={styles.itemIndex}>{idx + 1}.</span>
													<span className={styles.questionTitle}>
														{q.text || q.questionText || `Pytanie ${idx + 1}`}
													</span>
												</div>
												<VotersTable
													voters={votedList.length > 0 ? votedList : qVoters}
													emptyMessage="Brak szczegółów głosów dla tego pytania."
												/>
											</div>
										);
									})}
								</div>
							)}
						</section>
					</>
				)}

				{isFinished && isBatch && (
					<section className={`${styles.card} ${styles.section}`}>
						<div className={styles.sectionHeader}>
							<h2 className={styles.sectionTitle}>
								Głosowanie zbiorcze zakończone — wyniki
							</h2>
						</div>

						{isAnonymous ? (
							<p className={styles.desc}>
								Głosowanie było niejawne — lista osób, które oddały głos, nie
								jest dostępna.
							</p>
						) : batchQuestions.length === 0 ? (
							<p className={styles.muted}>Brak danych o pytaniach.</p>
						) : (
							<ol className={styles.questionsList}>
								{batchQuestions.map((q, idx) => {
									const qVoters = getQuestionVoters(vote, { ...q, index: idx });
									const votedList = qVoters.filter((v) => v.vote != null);
									const qFor =
										q.votesFor ??
										votedList.filter((v) => v.vote === "for").length;
									const qAgainst =
										q.votesAgainst ??
										votedList.filter((v) => v.vote === "against").length;
									const qAbstain =
										q.abstained ??
										votedList.filter((v) => v.vote === "abstain").length;

									return (
										<li
											key={q.id || q.questionId || idx}
											className={styles.questionItem}
										>
											<div className={styles.questionHead}>
												<span className={styles.itemIndex}>{idx + 1}.</span>
												<span className={styles.questionTitle}>
													{q.text || q.questionText || `Pytanie ${idx + 1}`}
												</span>
											</div>
											<p className={styles.desc}>
												ZA: <strong>{qFor}</strong> · PRZECIW:{" "}
												<strong>{qAgainst}</strong> · WSTRZYMANIE:{" "}
												<strong>{qAbstain}</strong>
											</p>
											<VotersTable
												voters={votedList.length > 0 ? votedList : qVoters}
												emptyMessage="Brak szczegółów głosów dla tego pytania."
											/>
										</li>
									);
								})}
							</ol>
						)}
					</section>
				)}
			</div>

			{/* Modal potwierdzenia – SINGLE */}
			{pendingVote && isActive && !isBatch && (
				<div
					className={styles.modalOverlay}
					role="dialog"
					aria-modal="true"
					aria-labelledby="vp-single-modal-title"
				>
					<div className={styles.modal}>
						<h3 id="vp-single-modal-title" className={styles.modalTitle}>
							Potwierdź głos
						</h3>
						<p className={styles.modalText}>
							Wybrana opcja: <strong>{formatVote(pendingVote)}</strong>. Czy
							potwierdzasz oddanie głosu?
						</p>
						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								disabled={submitting}
								onClick={() => setPendingVote(null)}
							>
								Anuluj
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={submitting}
								onClick={confirmVote}
							>
								{submitting ? "Wysyłanie…" : "Potwierdź"}
							</button>
						</div>
					</div>
				</div>
			)}

			{/* Modal potwierdzenia – BATCH */}
			{showBatchConfirm && isActive && isBatch && (
				<div
					className={styles.modalOverlay}
					role="dialog"
					aria-modal="true"
					aria-labelledby="vp-batch-modal-title"
				>
					<div className={`${styles.modal} ${styles.modalWide}`}>
						<h3 id="vp-batch-modal-title" className={styles.modalTitle}>
							Potwierdź wszystkie głosy
						</h3>
						<p className={styles.modalText}>
							Po zatwierdzeniu głosów nie będzie można ich zmienić.
						</p>

						<ol className={`${styles.summaryList} ${styles.summaryListModal}`}>
							{vote.questions.map((q, idx) => (
								<li key={q.id} className={styles.summaryItem}>
									<span className={styles.itemIndex}>{idx + 1}.</span>
									<span className={styles.summaryText}>{q.text}</span>
									<span
										className={`${styles.choiceTag} ${choiceTagClass(
											batchAnswers[q.id],
										)}`}
									>
										{formatVote(batchAnswers[q.id])}
									</span>
								</li>
							))}
						</ol>

						<div className={styles.modalActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								disabled={submitting}
								onClick={() => setShowBatchConfirm(false)}
							>
								Anuluj
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={submitting}
								onClick={confirmBatchVote}
							>
								{submitting ? "Wysyłanie…" : "Zatwierdź wszystkie"}
							</button>
						</div>
					</div>
				</div>
			)}
		</>
	);
}
