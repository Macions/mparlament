// src/features/resolutions/components/AmendmentPanel.jsx
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Trash2 } from "lucide-react";
import styles from "./AmendmentPanel.module.css";

const STATUS_LABEL = {
	pending: "Oczekuje",
	accepted: "Przyjęta",
	rejected: "Odrzucona",
	withdrawn: "Wycofana",
};

const STATUS_TONE = {
	pending: "warn",
	accepted: "ok",
	rejected: "bad",
	withdrawn: "neutral",
};

function StatusPill({ status }) {
	const tone = STATUS_TONE[status] ?? "neutral";
	return (
		<span className={`${styles.pill} ${styles[`pill--${tone}`]}`}>
			{STATUS_LABEL[status] ?? status}
		</span>
	);
}

export default function AmendmentPanel({
	open,
	onClose,
	resolutionSlug,
	context,
	amendments = [],
	currentUser,
	isAdminOrCoordinator = false,
	isClosed = false,
	onCreated,
	onUpdated,
}) {
	const [showForm, setShowForm] = useState(false);
	const [before, setBefore] = useState("");
	const [after, setAfter] = useState("");
	const [newChapterTitle, setNewChapterTitle] = useState("");
	const [newChapterSubtitle, setNewChapterSubtitle] = useState("");
	const [newChapterArticles, setNewChapterArticles] = useState("");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const [withdrawingId, setWithdrawingId] = useState(null);

	const isOpen = open ?? Boolean(context);
	const handleRefresh = onCreated ?? onUpdated;

	const isTitle = context?.type === "title";
	const isNewChapter = context?.type === "new_chapter";
	const isChapter = context?.type === "chapter";
	const isPoint = context?.type === "point";

	const chapterFullTitle = [context?.chapterTitle, context?.chapterSubtitle]
		.filter(Boolean)
		.join(" — ");

	const initialTitleText = context?.titleText ?? context?.title ?? "";

	const title = isTitle
		? initialTitleText || "Tytuł uchwały"
		: isNewChapter
			? `Nowy rozdział${context?.nextChapterNumber ? ` (Rozdział ${context.nextChapterNumber})` : ""}`
			: isChapter
				? (context?.chapterTitle ?? "Rozdział")
				: isPoint
					? `${context?.articleNumber ?? ""} ${context?.pointMarker ?? ""}`.trim()
					: (context?.articleNumber ?? "");

	useEffect(() => {
		if (isClosed) {
			setShowForm(false);
		}
	}, [isClosed]);

	useEffect(() => {
		if (!isOpen) {
			setShowForm(false);
			setBefore("");
			setAfter("");
			setNewChapterTitle("");
			setNewChapterSubtitle("");
			setNewChapterArticles("");
			setError("");
			setWithdrawingId(null);
		} else {
			if (isNewChapter && !isClosed) {
				setShowForm(true);
				setBefore("");
				setAfter("");
				setNewChapterTitle(
					context?.nextChapterNumber
						? `Rozdział ${context.nextChapterNumber}. `
						: "",
				);
				setNewChapterSubtitle("");
				setNewChapterArticles("");
			} else if (isTitle) {
				setShowForm(false);
				setBefore(initialTitleText);
				setAfter("");
			} else if (isChapter) {
				setShowForm(false);
				setBefore(chapterFullTitle);
				setAfter("");
			} else if (isPoint) {
				setShowForm(false);
				setBefore(context?.pointText ?? "");
				setAfter("");
			} else {
				setShowForm(false);
				setBefore(context?.articleText ?? "");
				setAfter("");
			}
		}
	}, [
		isOpen,
		isClosed,
		context,
		isTitle,
		isNewChapter,
		isChapter,
		isPoint,
		initialTitleText,
		chapterFullTitle,
	]);

	useEffect(() => {
		if (!isOpen) return;
		const onKey = (e) => {
			if (e.key === "Escape") onClose?.();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [isOpen, onClose]);

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (isClosed) {
			setError("Dodawanie poprawek jest zablokowane po upływie terminu.");
			return;
		}
		setSaving(true);
		setError("");
		try {
			const token = localStorage.getItem("token");

			let target;
			let changes;
			let contentDescription;

			if (isNewChapter) {
				const cleanChapterTitle = newChapterTitle.trim();
				const cleanChapterSubtitle = newChapterSubtitle.trim();
				const cleanBody = newChapterArticles.trim();

				if (!cleanChapterTitle) {
					throw new Error("Podaj tytuł nowego rozdziału.");
				}
				if (!cleanBody) {
					throw new Error("Wpisz treść lub artykuły nowego rozdziału.");
				}

				const headingSummary = cleanChapterSubtitle
					? `${cleanChapterTitle} — ${cleanChapterSubtitle}`
					: cleanChapterTitle;

				target = {
					type: "new_chapter",
					target: "new_chapter",
					article: null,
					section_id: "new_chapter",
					chapter_id: null,
					chapterId: null,
					chapterNumber: context?.nextChapterNumber ?? null,
					section: "new_chapter",
				};

				changes = [
					{
						field: "new_chapter",
						type: "add_chapter",
						chapterTitle: cleanChapterTitle,
						chapterSubtitle: cleanChapterSubtitle || null,
						before: "",
						after: `${headingSummary}\n\n${cleanBody}`,
					},
				];

				contentDescription = `Dodanie nowego rozdziału: ${headingSummary}`;
			} else if (isTitle) {
				target = {
					type: "title",
					article: null,
					section_id: "title",
					chapter_id: null,
					chapterId: null,
					section: "title",
				};

				changes = [
					{
						field: "title",
						before,
						after,
						type: after ? "modify" : "delete",
					},
				];

				contentDescription = `Zmiana tytułu uchwały: ${before || initialTitleText}`;
			} else if (isChapter) {
				target = {
					type: "chapter",
					article: null,
					section_id: `chapter__${context.chapterId}`,
					chapter_id: context.chapterId ?? null,
					chapterId: context.chapterId ?? null,
					section: "chapter",
				};

				changes = [
					{
						chapterId: context.chapterId,
						before,
						after,
						type: after ? "modify" : "delete",
					},
				];

				contentDescription = `Zmiana nazwy rozdziału: ${context.chapterTitle ?? ""}`;
			} else {
				const articleNumber =
					parseInt(
						(context?.articleNumber ?? "").match(/\d+/)?.[0] ?? "0",
						10,
					) || null;

				const sectionId = isPoint
					? `${context.articleId}__line_${context.pointIndex}`
					: context.articleId;

				target = {
					article: articleNumber,
					section_id: sectionId,
					chapter_id: context?.chapterId ?? null,
					section: "other",
				};

				changes = [
					{
						articleId: context.articleId,
						before,
						after,
						type: after ? "modify" : "delete",
					},
				];

				contentDescription = isPoint
					? `Zmiana punktu ${context.pointMarker ?? ""} w ${context.articleNumber}`
					: `Zmiana treści artykułu ${context.articleNumber}`;
			}

			const res = await fetch(
				`/api/resolutions/${encodeURIComponent(resolutionSlug)}/amendments`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...(token ? { Authorization: `Bearer ${token}` } : {}),
					},
					body: JSON.stringify({
						target,
						changes,
						author: currentUser?.name ?? "",
						authorId: currentUser?.id ?? null,
						club: currentUser?.club ?? null,
						content: contentDescription,
					}),
				},
			);
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || "Nie udało się dodać poprawki");
			}
			setBefore("");
			setAfter("");
			setNewChapterTitle("");
			setNewChapterSubtitle("");
			setNewChapterArticles("");
			setShowForm(false);
			if (handleRefresh) handleRefresh();
		} catch (err) {
			setError(err.message);
		} finally {
			setSaving(false);
		}
	};

	const handleWithdrawAmendment = async (id) => {
		setWithdrawingId(id);
		setError("");
		try {
			const token = localStorage.getItem("token");
			const res = await fetch(`/api/amendments/${id}/withdraw`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: `Bearer ${token}` } : {}),
				},
				body: JSON.stringify({}),
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || "Nie udało się wycofać poprawki");
			}
			if (handleRefresh) handleRefresh();
		} catch (err) {
			setError(err.message);
		} finally {
			setWithdrawingId(null);
		}
	};

	if (!isOpen) return null;

	const eyebrowLabel = isNewChapter
		? "Poprawka — nowy rozdział uchwały"
		: isTitle
			? "Poprawki do tytułu uchwały"
			: isChapter
				? "Poprawki do nazwy rozdziału"
				: isPoint
					? "Poprawka do punktu"
					: "Poprawki do artykułu";

	const beforeLabel = isTitle
		? "Obecny tytuł uchwały"
		: isChapter
			? "Obecna nazwa rozdziału"
			: "Obecna treść";

	const afterLabel = isTitle
		? "Nowy tytuł uchwały"
		: isChapter
			? "Nowa nazwa rozdziału"
			: "Nowa treść";

	const textareaRows = isTitle || isChapter ? 2 : 4;

	return createPortal(
		<>
			<div className={styles.overlay} onClick={onClose} />
			<aside
				className={styles.panel}
				role="dialog"
				aria-label={`Poprawki do ${title}`}
			>
				<header className={styles.head}>
					<div>
						<p className={styles.eyebrow}>{eyebrowLabel}</p>
						<h2 className={styles.title}>{title}</h2>
						{isChapter && context.chapterSubtitle && (
							<p className={styles.contextText}>{context.chapterSubtitle}</p>
						)}
						{isPoint && context.pointText && (
							<p className={styles.contextText}>{context.pointText}</p>
						)}
					</div>
					<button
						type="button"
						className={styles.closeBtn}
						onClick={onClose}
						aria-label="Zamknij"
					>
						<X size={18} />
					</button>
				</header>

				<div className={styles.body}>
					{amendments.length === 0 && !showForm && (
						<p className={styles.empty}>Brak poprawek.</p>
					)}

					{amendments.length > 0 && (
						<ul className={styles.list}>
							{amendments.map((a) => {
								const changes = a.changes ?? [];
								const first = changes[0] ?? {};
								const canWithdraw =
									a.status === "pending" &&
									currentUser &&
									(currentUser.id === a.authorId || isAdminOrCoordinator);
								return (
									<li
										key={a.id}
										className={`${styles.item} ${styles[`item--${a.status}`] ?? ""}`}
									>
										<div className={styles.itemMeta}>
											<strong>{a.author}</strong>
											{a.club && <span>{a.club}</span>}
											{a.createdAt && <span>{a.createdAt}</span>}
											<StatusPill status={a.status} />
										</div>
										{(first.before || first.after) && (
											<div className={styles.diff}>
												{first.before && (
													<div className={styles.diffBefore}>
														<span className={styles.diffLabel}>Przed</span>
														<p>{first.before}</p>
													</div>
												)}
												{first.after && (
													<div className={styles.diffAfter}>
														<span className={styles.diffLabel}>Po</span>
														<p>{first.after}</p>
													</div>
												)}
											</div>
										)}
										{a.withdrawnReason && (
											<p className={styles.withdrawnReason}>
												Powód wycofania: {a.withdrawnReason}
											</p>
										)}
										{canWithdraw && (
											<div className={styles.itemActions}>
												<button
													type="button"
													className={styles.btnDangerSmall}
													onClick={() => handleWithdrawAmendment(a.id)}
													disabled={withdrawingId === a.id}
												>
													<Trash2 size={13} />
													{withdrawingId === a.id
														? "Wycofywanie…"
														: "Usuń poprawkę"}
												</button>
											</div>
										)}
									</li>
								);
							})}
						</ul>
					)}

					{currentUser && !showForm && !isClosed && (
						<button
							type="button"
							className={styles.addBtn}
							onClick={() => setShowForm(true)}
						>
							+ Dodaj poprawkę
						</button>
					)}

					{isClosed && (
						<p className={styles.empty}>
							Dodawanie nowych poprawek jest zablokowane.
						</p>
					)}

					{showForm && !isClosed && (
						<form className={styles.form} onSubmit={handleSubmit}>
							{isNewChapter ? (
								<>
									<label className={styles.formField}>
										<span className={styles.formLabel}>
											Tytuł nowego rozdziału
										</span>
										<input
											type="text"
											className={styles.textarea}
											value={newChapterTitle}
											onChange={(e) => setNewChapterTitle(e.target.value)}
											placeholder="np. Rozdział 10. Przepisy końcowe"
											required
										/>
									</label>
									<label className={styles.formField}>
										<span className={styles.formLabel}>
											Podtytuł rozdziału (opcjonalnie)
										</span>
										<input
											type="text"
											className={styles.textarea}
											value={newChapterSubtitle}
											onChange={(e) => setNewChapterSubtitle(e.target.value)}
											placeholder="np. Postanowienia przejściowe"
										/>
									</label>
									<label className={styles.formField}>
										<span className={styles.formLabel}>
											Treść / artykuły nowego rozdziału
										</span>
										<textarea
											className={styles.textarea}
											value={newChapterArticles}
											onChange={(e) => setNewChapterArticles(e.target.value)}
											placeholder="np. Art. 45. Uchwała wchodzi w życie z dniem podjęcia."
											rows={6}
											required
										/>
									</label>
								</>
							) : (
								<>
									<label className={styles.formField}>
										<span className={styles.formLabel}>{beforeLabel}</span>
										<textarea
											className={styles.textarea}
											value={before}
											onChange={(e) => setBefore(e.target.value)}
											placeholder="Wklej obecną treść…"
											rows={textareaRows}
										/>
									</label>
									<label className={styles.formField}>
										<span className={styles.formLabel}>{afterLabel}</span>
										<textarea
											className={styles.textarea}
											value={after}
											onChange={(e) => setAfter(e.target.value)}
											placeholder="Wpisz nową treść (albo zostaw puste, żeby usunąć)…"
											rows={textareaRows}
										/>
									</label>
								</>
							)}

							{error && <p className={styles.error}>{error}</p>}
							<div className={styles.formActions}>
								<button
									type="submit"
									className={styles.btnPrimary}
									disabled={saving || isClosed}
								>
									{saving ? "Zapisywanie…" : "Zapisz poprawkę"}
								</button>
								<button
									type="button"
									className={styles.btnGhost}
									onClick={() => {
										setShowForm(false);
										setError("");
									}}
									disabled={saving}
								>
									Anuluj
								</button>
							</div>
						</form>
					)}
				</div>
			</aside>
		</>,
		document.body,
	);
}