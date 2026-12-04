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
							const item = await fetchLinkedItem(q.linkedItemType, q.linkedItemId);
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

	const rawStart =
		vote.startTime ?? vote.start_time ?? vote.startsAt ?? null;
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
		if (val === "for") return styles.choiceTagFor;
		if (val === "against") return styles.choiceTagAgainst;
		if (val === "abstain" || val === "abstained") return styles.choiceTagAbstain;
		return styles.choiceTagNone;
	};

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
						{isBatch && (
							<span className={`${styles.pill} ${styles.pillNeutral}`}>
								{batchSummary.total} pytań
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
									{vote.linkedItemType === "resolution" ? "Uchwała" : "Poprawka"}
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
														className={`${styles.choiceBtn} ${styles.choiceFor} ${answer === "for" ? styles.choiceSelected : ""
															}`}
														aria-pressed={answer === "for"}
														onClick={() => setAnswer(q.id, "for")}
													>
														ZA
													</button>
													<button
														type="button"
														className={`${styles.choiceBtn} ${styles.choiceAgainst} ${answer === "against" ? styles.choiceSelected : ""
															}`}
														aria-pressed={answer === "against"}
														onClick={() => setAnswer(q.id, "against")}
													>
														PRZECIW
													</button>
													<button
														type="button"
														className={`${styles.choiceBtn} ${styles.choiceAbstain} ${answer === "abstain" ? styles.choiceSelected : ""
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

				{isFinished && (
					<section className={`${styles.card} ${styles.section}`}>
						<h2 className={styles.sectionTitle}>Głosowanie zakończone</h2>
						<p className={styles.desc}>
							Przyjmowanie głosów zostało zakończone. Wyniki są dostępne na
							liście głosowań.
						</p>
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