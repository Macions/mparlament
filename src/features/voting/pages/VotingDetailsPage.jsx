import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import styles from "./VotingDetailsPage.module.css";
import { Lock, Check, X, Minus, Trash2 } from "lucide-react";

function formatVote(v) {
	switch (v) {
		case "for":
			return "ZA";
		case "against":
			return "PRZECIW";
		case "abstain":
		case "abstained":
			return "WSTRZYMANIE";
		default:
			return "BRAK";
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

	const votesFor = vote.votesFor ?? 0;
	const votesAgainst = vote.votesAgainst ?? 0;
	const abstained = vote.abstained ?? 0;
	const totalVotes = votesFor + votesAgainst + abstained;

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

	/* ─── Lista głosujących (single) ─── */
	const renderVotersList = () => {
		if (!isAnonymous && isFinished) {
			const voters = vote.votedUsers || [];
			if (voters.length === 0) {
				return <p className={styles.muted}>Brak danych o głosujących.</p>;
			}
			return (
				<div className={styles.votersSection}>
					<h3 className={styles.subTitle}>Lista głosujących</h3>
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
								{voters.map((voter, index) => {
									const value = voter.vote ?? null;
									return (
										<tr key={voter.id || index} className={styles.tr}>
											<td className={`${styles.td} ${styles.tdIndex}`}>
												{index + 1}
											</td>
											<td className={styles.td}>
												<strong>{voter.name || `Użytkownik ${voter.id}`}</strong>
											</td>
											<td className={styles.td}>{voter.club || "—"}</td>
											<td className={styles.td}>
												<span
													className={`${styles.voteBadge} ${value
															? styles[
															`vote_${value === "abstained" ? "abstain" : value}`
															]
															: styles.vote_missing
														}`}
												>
													{value === "for" && <Check size={12} />}
													{value === "against" && <X size={12} />}
													{(value === "abstain" || value === "abstained") && (
														<Minus size={12} />
													)}
													{formatVote(value)}
												</span>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</div>
			);
		}

		if (isAnonymous) {
			return (
				<div className={styles.note}>
					<Lock size={16} />
					<span>
						Głosowanie jest niejawne — lista głosujących nie jest dostępna.
					</span>
				</div>
			);
		}

		return null;
	};

	/* ─── Batch — wyniki per pytanie ─── */
	const renderBatchResults = () => {
		const results = vote.resultsPerQuestion || vote.questions || [];
		if (!results.length) {
			return <p className={styles.muted}>Brak danych o pytaniach.</p>;
		}

		return (
			<div className={styles.batchList}>
				{results.map((q, idx) => {
					const qFor = q.votesFor ?? 0;
					const qAgainst = q.votesAgainst ?? 0;
					const qAbstain = q.abstained ?? 0;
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
									<p className={styles.batchText}>{q.text || q.questionText}</p>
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
									className={`${styles.pill} ${qResult === "passed"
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

							{!isAnonymous &&
								vote.votersPerQuestion &&
								(() => {
									const qId = q.questionId || q.id;
									const allVoters =
										vote.votersPerQuestion.find(
											(v) => String(v.questionId) === String(qId),
										)?.voters || [];
									if (allVoters.length === 0) return null;
									const votedVoters = allVoters.filter((v) => v.vote);
									const missingCount = allVoters.length - votedVoters.length;

									return (
										<details className={styles.batchDetails}>
											<summary className={styles.batchSummary}>
												Lista głosujących — {votedVoters.length}{" "}
												{votedVoters.length === 1 ? "osoba" : "osób"}
												{missingCount > 0 &&
													` (${missingCount} nie zagłosowało)`}
											</summary>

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
														{votedVoters.map((voter, vIdx) => {
															const value = voter.vote;
															return (
																<tr key={voter.id || vIdx} className={styles.tr}>
																	<td
																		className={`${styles.td} ${styles.tdIndex}`}
																	>
																		{vIdx + 1}
																	</td>
																	<td className={styles.td}>
																		{voter.name || `Użytkownik ${voter.id}`}
																	</td>
																	<td className={styles.td}>
																		{voter.club || "—"}
																	</td>
																	<td className={styles.td}>
																		<span
																			className={`${styles.voteBadge} ${styles[
																				`vote_${value === "abstained" ? "abstain" : value}`
																				] || ""
																				}`}
																		>
																			{value === "for" && <Check size={12} />}
																			{value === "against" && <X size={12} />}
																			{(value === "abstain" ||
																				value === "abstained") && (
																					<Minus size={12} />
																				)}
																			{formatVote(value)}
																		</span>
																	</td>
																</tr>
															);
														})}
													</tbody>
												</table>
											</div>

											{missingCount > 0 && (
												<p className={styles.muted}>
													{missingCount}{" "}
													{missingCount === 1
														? "osoba nie oddała"
														: "osób nie oddało"}{" "}
													głosu na to pytanie.
												</p>
											)}
										</details>
									);
								})()}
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
					<span className={styles.infoValue}>{formatDateTime(vote.startTime)}</span>
				</div>
				<div className={styles.infoCell}>
					<span className={styles.infoLabel}>Koniec</span>
					<span className={styles.infoValue}>{formatDateTime(vote.endTime)}</span>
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
						Pytania i opcje prezentowane są w kolejności, w jakiej będą
						głosowane.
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
								{vote.hasVoted ? formatVote(vote.myVote) : "Nie głosowałeś"}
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