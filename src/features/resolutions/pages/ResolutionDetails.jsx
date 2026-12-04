import { useEffect, useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import styles from "./ResolutionDetails.module.css";
import { createPortal } from "react-dom";
import {
	Trash2,
	Pencil,
	Save,
	X,
	FileText,
	Users,
	MessageSquare,
	Undo2,
	Clock,
	Lock,
} from "lucide-react";
import AmendmentPanel from "../components/AmendmentPanel";

// 30.11.2026 o godz. 00:30 (CET / +01:00)
const AMENDMENT_DEADLINE = new Date("2026-11-30T00:30:00+01:00");

function formatRemainingTime(diffMs) {
	if (diffMs <= 0) return "0s";
	const totalSeconds = Math.floor(diffMs / 1000);
	const days = Math.floor(totalSeconds / 86400);
	const hours = Math.floor((totalSeconds % 86400) / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	const parts = [];
	if (days > 0) parts.push(`${days}d`);
	if (hours > 0 || days > 0) parts.push(`${hours}g`);
	if (minutes > 0 || hours > 0 || days > 0) parts.push(`${minutes}m`);
	parts.push(`${seconds}s`);
	return parts.join(" ");
}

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

const NON_CLUB_VALUES = new Set([
	"niezrzeszony",
	"niezrzeszona",
	"brak",
	"osobista",
]);

function isClubResolution(resolution) {
	if (!resolution) return false;
	if (resolution.type === "personal") return false;
	if (resolution.type === "club" || resolution.isClubResolution === true) {
		return true;
	}
	const clubName = (resolution.club || resolution.party || "").trim();
	if (!clubName) return false;
	return !NON_CLUB_VALUES.has(clubName.toLowerCase());
}

function getClubBadgeLabel(resolution) {
	if (!isClubResolution(resolution)) return null;
	const clubName = (resolution.club || resolution.party || "").trim();
	return clubName && !NON_CLUB_VALUES.has(clubName.toLowerCase())
		? `Uchwała klubowa · ${clubName}`
		: "Uchwała klubowa";
}

function StatusPill({ status }) {
	const tone = STATUS_TONE[status] ?? "neutral";
	return (
		<span className={`${styles.pill} ${styles[`pill--${tone}`]}`}>
			{STATUS_LABEL[status] ?? status}
		</span>
	);
}

function formatDate(iso) {
	if (!iso) return null;
	const [y, m, d] = iso.split("-");
	if (!y || !m || !d) return iso;
	return `${d}.${m}.${y}`;
}

function parseLineBack(raw) {
	const match = raw.match(
		/^(\s*)(\d+\.|\d+\)|[a-z]\)|[a-z]\.|[IVXLCDM]+[.)]|–)\s+(.*)$/i,
	);
	if (match) {
		const indent = match[1].replace(/\t/g, "  ").length;
		const level = Math.floor(indent / 2) + 1;
		return { marker: match[2], text: match[3], level, type: "list-item" };
	}
	return { marker: null, text: raw, level: 1, type: "paragraph" };
}

function parseChanges(raw) {
	if (Array.isArray(raw)) return raw;
	if (typeof raw !== "string") return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function parseTarget(raw) {
	if (!raw) return null;
	if (typeof raw === "object") return raw;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

function normalizeTargetKey(target) {
	if (!target) return "general";
	if (
		target.type === "title" ||
		target.target === "title" ||
		target.section_id === "title"
	) {
		return "title";
	}
	if (
		target.type === "new_chapter" ||
		target.target === "new_chapter" ||
		target.section_id === "new_chapter" ||
		target.section === "new_chapter"
	) {
		return "new_chapter";
	}
	if (target.section_id) return String(target.section_id);
	if (
		target.chapterId != null &&
		target.articleId == null &&
		(target.type === "chapter" || target.type == null)
	) {
		return `chapter__${target.chapterId}`;
	}
	if (target.articleId != null && target.line != null) {
		return `${target.articleId}__line_${target.line}`;
	}
	if (target.articleId != null) return String(target.articleId);
	return "general";
}

export default function ResolutionDetails() {
	const { slug } = useParams();
	const navigate = useNavigate();

	const [resolution, setResolution] = useState(null);
	const [signedUsers, setSignedUsers] = useState([]);
	const [session, setSession] = useState(null);
	const [currentUser, setCurrentUser] = useState(null);
	const [amendments, setAmendments] = useState([]);
	const [showConfirm, setShowConfirm] = useState(false);
	const [actionType, setActionType] = useState(null);
	const [showSignatures, setShowSignatures] = useState(false);
	const [loading, setLoading] = useState(true);
	const [errorMessage, setErrorMessage] = useState(null);
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const [showWithdrawConfirm, setShowWithdrawConfirm] = useState(false);

	const [isEditing, setIsEditing] = useState(false);
	const [editedData, setEditedData] = useState(null);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState(null);

	const [clubToggleOpen, setClubToggleOpen] = useState(false);
	const [clubToggleSaving, setClubToggleSaving] = useState(false);
	const [clubToggleError, setClubToggleError] = useState(null);
	const [clubsList, setClubsList] = useState([]);
	const [selectedClub, setSelectedClub] = useState("");

	const [panelContext, setPanelContext] = useState(null);
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		const interval = setInterval(() => {
			setNow(Date.now());
		}, 1000);
		return () => clearInterval(interval);
	}, []);

	const remainingMs = AMENDMENT_DEADLINE.getTime() - now;
	const isAmendmentClosed = remainingMs <= 0;

	const openAmendmentPanel = (ctx) => {
		setPanelContext(ctx);
	};

	useEffect(() => {
		window.scrollTo({ top: 0, behavior: "instant" });
	}, []);

	useEffect(() => {
		const token = localStorage.getItem("token");
		const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
		fetch("/api/clubs", { headers: authHeaders })
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				const raw = Array.isArray(d) ? d : (d?.clubs ?? []);
				const filtered = raw.filter(
					(c) =>
						(c?.name ?? "").trim().toLowerCase() !== "zespół organizacyjny",
				);
				setClubsList(filtered);
			})
			.catch(() => { });
	}, []);

	useEffect(() => {
		if (!slug) return;
		fetchResolution();
	}, [slug]);

	const fetchResolution = async () => {
		if (!slug) return;
		setLoading(true);
		setErrorMessage(null);
		try {
			const token = localStorage.getItem("token");
			const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

			const [res, amendRes] = await Promise.all([
				fetch(`/api/resolutions/${encodeURIComponent(slug)}`, {
					headers: authHeaders,
				}),
				fetch(`/api/resolutions/${encodeURIComponent(slug)}/amendments`, {
					headers: authHeaders,
				}),
			]);

			if (!res.ok) throw new Error("Nie znaleziono uchwały");
			const data = await res.json();
			setResolution(data.resolution);
			setSignedUsers(data.signedUsers ?? []);
			setSession(data.session);

			if (amendRes.ok) {
				const amendData = await amendRes.json();
				setAmendments(amendData.amendments ?? []);
			} else {
				setAmendments([]);
			}

			try {
				const tokenData = localStorage.getItem("token");
				let token2 = null;
				try {
					const parsed = JSON.parse(tokenData);
					token2 = parsed?.token;
				} catch {
					token2 = tokenData;
				}
				const meRes = await fetch("/api/auth/me", {
					headers: token2 ? { Authorization: `Bearer ${token2}` } : {},
				});
				if (meRes.ok) {
					const me = await meRes.json();
					setCurrentUser({
						...me,
						hasSigned:
							data.signedUsers?.some((u) => u.name === me.name) ?? false,
						isAuthor: data.resolution?.authorId === me.id,
					});
				} else {
					setCurrentUser(null);
				}
			} catch (err) {
				console.error("Nie udało się pobrać currentUser:", err);
				setCurrentUser(null);
			}
		} catch (error) {
			setErrorMessage(error.message);
		} finally {
			setLoading(false);
		}
	};

	const handleSignatureAction = async () => {
		const endpoint = `/api/resolutions/${resolution.id}/sign`;
		const method = actionType === "sign" ? "POST" : "DELETE";
		const token = localStorage.getItem("token");
		if (!token) {
			setErrorMessage("Musisz być zalogowany, aby podpisać uchwałę.");
			return;
		}
		try {
			const res = await fetch(endpoint, {
				method,
				headers: { Authorization: `Bearer ${token}` },
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || "Wystąpił błąd");
			}
			setShowConfirm(false);
			setErrorMessage(null);
			await fetchResolution();
		} catch (error) {
			setErrorMessage(error.message);
		}
	};

	const handleDeleteResolution = async () => {
		try {
			const token = localStorage.getItem("token");
			const res = await fetch(`/api/resolutions/${resolution.id}`, {
				method: "DELETE",
				headers: { Authorization: `Bearer ${token}` },
			});
			if (!res.ok) {
				const data = await res.json();
				throw new Error(data.message || "Wystąpił błąd podczas usuwania");
			}
			setShowDeleteConfirm(false);
			navigate("/uchwaly");
		} catch (error) {
			setErrorMessage(error.message);
		}
	};

	const handleWithdrawResolution = async () => {
		try {
			const token = localStorage.getItem("token");
			const res = await fetch(`/api/resolutions/${resolution.id}/withdraw`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
				},
				body: JSON.stringify({}),
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || "Nie udało się wycofać uchwały");
			}
			setShowWithdrawConfirm(false);
			await fetchResolution();
		} catch (error) {
			setErrorMessage(error.message);
		}
	};

	const currentIsClub = isClubResolution(resolution);

	const openClubToggle = () => {
		const initialClub =
			resolution?.club ||
			(currentIsClub ? resolution?.party : "") ||
			currentUser?.club ||
			clubsList[0]?.name ||
			"";
		setSelectedClub(initialClub);
		setClubToggleError(null);
		setClubToggleOpen(true);
	};

	const handleToggleClubStatus = async (nextIsClub) => {
		setClubToggleSaving(true);
		setClubToggleError(null);
		try {
			const token = localStorage.getItem("token");
			const clubToSend = nextIsClub
				? (
					selectedClub ||
					currentUser?.club ||
					clubsList[0]?.name ||
					""
				).trim()
				: null;

			if (nextIsClub && !clubToSend) {
				throw new Error("Wybierz klub dla uchwały klubowej.");
			}

			const res = await fetch(`/api/resolutions/${resolution.id}/club`, {
				method: "PATCH",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
				},
				body: JSON.stringify({
					isClubResolution: nextIsClub,
					type: nextIsClub ? "club" : "personal",
					club: clubToSend,
				}),
			});

			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(
					data.message || "Nie udało się zmienić statusu klubowego uchwały",
				);
			}

			setClubToggleOpen(false);
			await fetchResolution();
		} catch (err) {
			setClubToggleError(err.message);
		} finally {
			setClubToggleSaving(false);
		}
	};

	const getUserRole = (user) => {
		if (!user) return "member";
		if (user.role_id === 1) return "admin";
		if (user.role_id === 2 || user.role_id === 3) return "coordinator";
		if (user.role_id === 4) return "member";
		const role = user.role?.toLowerCase();
		if (role === "admin" || role === "zarząd") return "admin";
		if (role === "coordinator" || role === "koordynator") return "coordinator";
		return "member";
	};

	const splitContentIntoLines = (content) => {
		if (!content)
			return [{ marker: null, text: "", level: 1, type: "paragraph" }];
		const rawLines = content
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => l);

		const merged = [];
		for (const line of rawLines) {
			const isLoneDigit = /^\d{1,2}$/.test(line);
			const isLoneNumberWithDot = /^\d{1,2}[.)]$/.test(line);
			const isLoneArt = /^[""„”'']?Art\.?$/i.test(line);
			const isLoneQuote = /^[""„”'']$/.test(line);
			const isArtStart = /^[""„”'']?Art\.?\s*$/i.test(line);

			if (
				merged.length > 0 &&
				(isLoneDigit ||
					isLoneNumberWithDot ||
					isLoneArt ||
					isLoneQuote ||
					isArtStart)
			) {
				merged[merged.length - 1] += " " + line;
			} else {
				merged.push(line);
			}
		}

		return merged.map((line) => {
			const m = line.match(
				/^(\d+[a-z]?[.)]|[a-z]\)|[a-z]\.|[IVXLCDM]+[.)])\s+(.+)$/i,
			);
			if (m) {
				const marker = m[1];
				const text = m[2];
				let level = 1;
				if (/^\d+\.$/.test(marker)) level = 1;
				else if (/^\d+\)$/.test(marker)) level = 2;
				else if (/^[a-z]\)$/.test(marker)) level = 3;
				else if (/^[IVXLCDM]+[.)]$/i.test(marker)) level = 4;
				return { marker, text, level, type: "list-item" };
			}
			return { marker: null, text: line, level: 1, type: "paragraph" };
		});
	};

	const startEditing = () => {
		const clone = JSON.parse(JSON.stringify(resolution));
		clone.chapters = (clone.chapters || []).map((ch, chIdx) => ({
			id: ch.id ?? `ch-${chIdx}-${Date.now()}`,
			title: ch.title || "",
			subtitle: ch.subtitle || "",
			articles: (ch.articles || []).map((art, artIdx) => ({
				id: art.id ?? `art-${chIdx}-${artIdx}-${Date.now()}`,
				number: art.number || `Art. ${artIdx + 1}`,
				content: art.content || "",
				contentLines:
					art.contentLines && art.contentLines.length > 0
						? art.contentLines.map((l) =>
							typeof l === "string"
								? { marker: null, text: l, level: 1, type: "paragraph" }
								: { ...l },
						)
						: splitContentIntoLines(art.content || ""),
			})),
		}));
		setEditedData(clone);
		setSaveError(null);
		setIsEditing(true);
	};

	const cancelEditing = () => {
		setIsEditing(false);
		setEditedData(null);
		setSaveError(null);
	};

	const updateField = (path, value) => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			let target = newData;
			for (let i = 0; i < path.length - 1; i++) target = target[path[i]];
			target[path[path.length - 1]] = value;
			return newData;
		});
	};

	const addChapter = () => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			newData.chapters.push({
				id: `ch-${Date.now()}`,
				title: "Rozdział nowy",
				subtitle: "",
				articles: [],
			});
			return newData;
		});
	};

	const removeChapter = (chIndex) => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			newData.chapters.splice(chIndex, 1);
			return newData;
		});
	};

	const addArticle = (chIndex) => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			newData.chapters[chIndex].articles.push({
				id: `art-${Date.now()}`,
				number: `Art. ${newData.chapters[chIndex].articles.length + 1}`,
				content: "",
				contentLines: [{ marker: null, text: "", level: 1, type: "paragraph" }],
			});
			return newData;
		});
	};

	const removeArticle = (chIndex, artIndex) => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			newData.chapters[chIndex].articles.splice(artIndex, 1);
			return newData;
		});
	};

	const handleSaveResolution = async () => {
		if (!editedData) return;
		setSaving(true);
		setSaveError(null);
		try {
			const token = localStorage.getItem("token");
			const res = await fetch(`/api/resolutions/${resolution.id}`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
				},
				body: JSON.stringify({
					title: editedData.title,
					preamble: editedData.preamble,
					chapters: editedData.chapters,
				}),
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || "Nie udało się zapisać zmian");
			}
			setIsEditing(false);
			setEditedData(null);
			await fetchResolution();
		} catch (error) {
			setSaveError(error.message);
		} finally {
			setSaving(false);
		}
	};

	const amendmentsByKey = useMemo(() => {
		const map = new Map();
		const pushToKey = (k, item) => {
			if (!k) return;
			if (!map.has(k)) map.set(k, []);
			map.get(k).push(item);
		};

		for (const a of amendments) {
			const target = parseTarget(a.target);
			const key = normalizeTargetKey(target);
			const item = {
				...a,
				changes: parseChanges(a.changes),
			};

			const chapterPart = target?.chapter_id ?? target?.chapterId;
			if (
				chapterPart &&
				key &&
				!key.startsWith(`${chapterPart}__`) &&
				!key.startsWith("chapter__")
			) {
				pushToKey(`${chapterPart}__${key}`, item);
			} else {
				pushToKey(key, item);
			}
		}
		return map;
	}, [amendments]);
	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie…</p>
			</div>
		);
	}

	if (!resolution) {
		return (
			<div className={styles.page}>
				<div className={styles.empty}>
					<p className={styles.emptyTitle}>Nie znaleziono uchwały</p>
					<p className={styles.emptyText}>
						{errorMessage ||
							"Uchwała mogła zostać usunięta lub zmienił się link."}
					</p>
					<Link to="/uchwaly" className={styles.btnOutline}>
						Wróć do uchwał
					</Link>
				</div>
			</div>
		);
	}

	const userRole = getUserRole(currentUser);
	const isAdminOrCoordinator =
		userRole === "admin" || userRole === "coordinator";
	const isAdmin = userRole === "admin";
	const clubBadgeLabel = getClubBadgeLabel(resolution);
	const titleAmendments = amendmentsByKey.get("title") ?? [];
	const newChapterAmendments = amendmentsByKey.get("new_chapter") ?? [];

	const panelAmendments = panelContext
		? (amendmentsByKey.get(
			panelContext.type === "title"
				? "title"
				: panelContext.type === "new_chapter"
					? "new_chapter"
					: panelContext.type === "chapter"
						? `chapter__${panelContext.chapterId}`
						: panelContext.type === "point"
							? `${panelContext.articleId}__line_${panelContext.pointIndex}`
							: panelContext.chapterId
								? `${panelContext.chapterId}__${panelContext.articleId}`
								: panelContext.articleId,
		) ?? [])
		: [];

	return (
		<div className={styles.page}>
			<div className={styles.breadcrumb}>
				<Link to="/uchwaly" className={styles.breadcrumbLink}>
					← Wróć do uchwał
				</Link>
				{session && (
					<span className={styles.breadcrumbSession}>
						{session.city}
						{session.date && ` · ${formatDate(session.date)}`}
					</span>
				)}
			</div>

			<div
				role="status"
				aria-live="polite"
				style={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					gap: "12px",
					flexWrap: "wrap",
					padding: "12px 16px",
					marginBottom: "16px",
					borderRadius: "10px",
					border: isAmendmentClosed
						? "1px solid rgba(220, 38, 38, 0.35)"
						: "1px solid rgba(217, 119, 6, 0.35)",
					backgroundColor: isAmendmentClosed
						? "rgba(220, 38, 38, 0.08)"
						: "rgba(217, 119, 6, 0.08)",
					color: isAmendmentClosed ? "#991b1b" : "#92400e",
					fontSize: "0.92rem",
				}}
			>
				<div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
					{isAmendmentClosed ? (
						<Lock size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
					) : (
						<Clock size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
					)}
					<span>
						{isAmendmentClosed ? (
							<>
								<strong>Dodawanie poprawek zablokowane</strong> — termin
								przyjmowania poprawek upłynął{" "}
								<strong>30.11.2026 o 00:30</strong>.
							</>
						) : (
							<>
								Możliwość dodawania poprawek wyłącza się{" "}
								<strong>30.11.2026 o 00:30</strong>.
							</>
						)}
					</span>
				</div>
				{!isAmendmentClosed && (
					<span
						style={{
							fontWeight: 600,
							fontVariantNumeric: "tabular-nums",
							whiteSpace: "nowrap",
						}}
					>
						Pozostało: {formatRemainingTime(remainingMs)}
					</span>
				)}
			</div>

			<header className={styles.header}>
				<div className={styles.headerMeta}>
					<StatusPill status={resolution.status} />
					{clubBadgeLabel && (
						<span className={styles.headerParty}>{clubBadgeLabel}</span>
					)}
				</div>

				{isEditing ? (
					<textarea
						className={styles.titleInput}
						value={editedData.title}
						onChange={(e) => updateField(["title"], e.target.value)}
						rows={2}
					/>
				) : (
					<div className={styles.titleRow}>
						<h1 className={styles.title}>{resolution.title}</h1>
						<button
							type="button"
							className={styles.amendmentsBtn}
							title={
								isAmendmentClosed
									? "Dodawanie poprawek zablokowane po 30.11.2026, 00:30"
									: undefined
							}
							onClick={() =>
								openAmendmentPanel({
									type: "title",
									titleText: resolution.title || "",
								})
							}
						>
							<MessageSquare size={14} aria-hidden="true" />
							{titleAmendments.length > 0
								? `Poprawki (${titleAmendments.length})`
								: "Dodaj poprawkę"}
						</button>
					</div>
				)}

				<p className={styles.byline}>
					Dodana przez <strong>{resolution.author}</strong>
					{resolution.createdAt && (
						<span> · {formatDate(resolution.createdAt)}</span>
					)}
				</p>
			</header>

			{isEditing ? (
				<section className={styles.editorSection}>
					<label className={styles.editorLabel}>Preambuła</label>
					<textarea
						className={styles.textarea}
						value={editedData.preamble || ""}
						onChange={(e) => updateField(["preamble"], e.target.value)}
						placeholder="Preambuła…"
						rows={6}
					/>
				</section>
			) : (
				resolution.preamble && (
					<blockquote className={styles.preamble}>
						{resolution.preamble}
					</blockquote>
				)
			)}

			<section className={styles.metaGrid}>
				<div className={styles.metaCard}>
					<div className={styles.metaIcon}>
						<FileText size={16} aria-hidden="true" />
					</div>
					<div className={styles.metaBody}>
						<span className={styles.metaLabel}>Załącznik</span>
						{resolution.filePath ? (
							<a
								href={resolution.filePath}
								className={styles.metaValueLink}
								target="_blank"
								rel="noopener noreferrer"
								title={resolution.fileName || "Pobierz plik"}
							>
								{resolution.fileName || "Pobierz plik"}
							</a>
						) : resolution.fileName ? (
							<a
								href={`/uploads/resolutions/${resolution.fileName}`}
								className={styles.metaValueLink}
								target="_blank"
								rel="noopener noreferrer"
								title={resolution.fileName}
							>
								{resolution.fileName}
							</a>
						) : (
							<span className={styles.metaValueMuted}>Brak załącznika</span>
						)}
					</div>
				</div>

				<div className={styles.metaCard}>
					<div className={styles.metaIcon}>
						<Users size={16} aria-hidden="true" />
					</div>
					<div className={styles.metaBody}>
						<span className={styles.metaLabel}>Podpisy</span>
						<div className={styles.signaturesRow}>
							<strong className={styles.signaturesCount}>
								{resolution.signatures}
							</strong>
							<span className={styles.metaValueMuted}>
								{resolution.signatures === 1 ? "podpis" : "podpisów"}
							</span>
							<button
								type="button"
								className={styles.linkBtn}
								onClick={() => setShowSignatures(true)}
							>
								Zobacz listę
							</button>
						</div>
					</div>
				</div>
			</section>

			<section className={styles.content}>
				<div className={styles.contentHead}>
					<h2 className={styles.contentTitle}>Treść uchwały</h2>
					<div className={styles.contentActions}>
						{!isEditing && (
							<button
								type="button"
								className={styles.amendmentsBtn}
								title={
									isAmendmentClosed
										? "Dodawanie poprawek zablokowane po 30.11.2026, 00:30"
										: undefined
								}
								onClick={() =>
									openAmendmentPanel({
										type: "new_chapter",
										nextChapterNumber: (resolution.chapters?.length ?? 0) + 1,
									})
								}
							>
								<MessageSquare size={14} aria-hidden="true" />
								{newChapterAmendments.length > 0
									? `Nowy rozdział (${newChapterAmendments.length})`
									: "Dodaj rozdział (poprawka)"}
							</button>
						)}
						{isEditing && (
							<button
								type="button"
								onClick={addChapter}
								className={styles.btnGhost}
							>
								+ Dodaj rozdział
							</button>
						)}
					</div>
				</div>

				{isEditing ? (
					<div className={styles.chapters}>
						{editedData.chapters.map((chapter, chIndex) => (
							<article key={chapter.id} className={styles.chapter}>
								<header className={styles.chapterHead}>
									<div className={styles.chapterTitles}>
										<input
											type="text"
											className={styles.chapterTitleInput}
											value={chapter.title}
											onChange={(e) =>
												updateField(
													["chapters", chIndex, "title"],
													e.target.value,
												)
											}
											placeholder="Numer rozdziału"
										/>
										<input
											type="text"
											className={styles.chapterSubtitleInput}
											value={chapter.subtitle || ""}
											onChange={(e) =>
												updateField(
													["chapters", chIndex, "subtitle"],
													e.target.value,
												)
											}
											placeholder="Tytuł rozdziału"
										/>
									</div>
									<button
										type="button"
										onClick={() => removeChapter(chIndex)}
										className={styles.btnDangerSmall}
									>
										Usuń rozdział
									</button>
								</header>

								<div className={styles.articles}>
									{chapter.articles.map((article, artIndex) => (
										<div key={article.id} className={styles.article}>
											<div className={styles.articleHead}>
												<input
													type="text"
													className={styles.articleNumberInput}
													value={article.number}
													onChange={(e) =>
														updateField(
															[
																"chapters",
																chIndex,
																"articles",
																artIndex,
																"number",
															],
															e.target.value,
														)
													}
												/>
												<button
													type="button"
													onClick={() => removeArticle(chIndex, artIndex)}
													className={styles.btnDangerSmall}
												>
													Usuń
												</button>
											</div>

											<div className={styles.articleLines}>
												{article.contentLines.map((line, lineIndex) => {
													const indent = "  ".repeat((line.level || 1) - 1);
													const displayValue = line.marker
														? `${indent}${line.marker} ${line.text}`
														: `${indent}${line.text || ""}`;

													return (
														<div
															key={lineIndex}
															className={styles.articleLine}
															data-level={line.level || 1}
														>
															<textarea
																className={styles.textarea}
																value={displayValue}
																onChange={(e) => {
																	const raw = e.target.value;
																	const parsedLine = parseLineBack(raw);
																	const newLines = structuredClone(
																		article.contentLines,
																	);
																	newLines[lineIndex] = parsedLine;

																	updateField(
																		[
																			"chapters",
																			chIndex,
																			"articles",
																			artIndex,
																			"contentLines",
																		],
																		newLines,
																	);
																	updateField(
																		[
																			"chapters",
																			chIndex,
																			"articles",
																			artIndex,
																			"content",
																		],
																		newLines
																			.map((l) =>
																				l.marker
																					? `${l.marker} ${l.text}`
																					: l.text,
																			)
																			.join("\n"),
																	);
																}}
																placeholder={`Punkt ${lineIndex + 1}…`}
																rows={Math.max(
																	2,
																	Math.ceil(displayValue.length / 80),
																)}
															/>
															<button
																type="button"
																onClick={() => {
																	const newLines = structuredClone(
																		article.contentLines,
																	);
																	newLines.splice(lineIndex, 1);
																	if (newLines.length === 0) {
																		newLines.push({
																			marker: null,
																			text: "",
																			level: 1,
																			type: "paragraph",
																		});
																	}
																	updateField(
																		[
																			"chapters",
																			chIndex,
																			"articles",
																			artIndex,
																			"contentLines",
																		],
																		newLines,
																	);
																	updateField(
																		[
																			"chapters",
																			chIndex,
																			"articles",
																			artIndex,
																			"content",
																		],
																		newLines
																			.map((l) =>
																				l.marker
																					? `${l.marker} ${l.text}`
																					: l.text,
																			)
																			.join("\n"),
																	);
																}}
																className={styles.btnDangerSmall}
																title="Usuń linię"
															>
																×
															</button>
														</div>
													);
												})}

												<button
													type="button"
													onClick={() => {
														const newLines = structuredClone(
															article.contentLines,
														);
														newLines.push({
															marker: null,
															text: "",
															level: 1,
															type: "paragraph",
														});
														updateField(
															[
																"chapters",
																chIndex,
																"articles",
																artIndex,
																"contentLines",
															],
															newLines,
														);
														updateField(
															[
																"chapters",
																chIndex,
																"articles",
																artIndex,
																"content",
															],
															newLines
																.map((l) =>
																	l.marker ? `${l.marker} ${l.text}` : l.text,
																)
																.join("\n"),
														);
													}}
													className={styles.btnGhost}
												>
													+ Dodaj linię
												</button>
											</div>
										</div>
									))}

									<button
										type="button"
										onClick={() => addArticle(chIndex)}
										className={styles.btnGhost}
									>
										+ Dodaj artykuł
									</button>
								</div>
							</article>
						))}
					</div>
				) : (
					<>
						{resolution.chapters?.map((chapter, chIndex) => {
							const chapterId = chapter.id ?? `ch-${chIndex}`;
							const chapterAmendments =
								amendmentsByKey.get(`chapter__${chapterId}`) ?? [];

							return (
								<article key={chapterId} className={styles.chapter}>
									<header className={styles.chapterHead}>
										<div className={styles.chapterTitles}>
											<h3 className={styles.chapterTitle}>{chapter.title}</h3>
											{chapter.subtitle && (
												<p className={styles.chapterSubtitle}>
													{chapter.subtitle}
												</p>
											)}
										</div>
										<button
											type="button"
											className={styles.amendmentsBtn}
											title={
												isAmendmentClosed
													? "Dodawanie poprawek zablokowane po 30.11.2026, 00:30"
													: undefined
											}
											onClick={() =>
												openAmendmentPanel({
													type: "chapter",
													chapterId,
													chapterTitle: chapter.title,
													chapterSubtitle: chapter.subtitle || "",
												})
											}
										>
											<MessageSquare size={14} aria-hidden="true" />
											{chapterAmendments.length > 0
												? `Poprawki (${chapterAmendments.length})`
												: "Dodaj poprawkę"}
										</button>
									</header>

									{(chapter.articles || []).map((article, artIndex) => {
										const scopedKey = `${chapterId}__${article.id}`;
										const articleAmendments =
											amendmentsByKey.get(scopedKey) ?? [];
										return (
											<div
												key={article.id || artIndex}
												className={styles.article}
											>
												<div className={styles.articleHeaderRow}>
													<h4 className={styles.articleNumber}>
														{article.number}
													</h4>
													<button
														type="button"
														className={styles.amendmentsBtn}
														title={
															isAmendmentClosed
																? "Dodawanie poprawek zablokowane po 30.11.2026, 00:30"
																: undefined
														}
														onClick={() =>
															openAmendmentPanel({
																type: "article",
																articleId: article.id,
																articleNumber: article.number,
																chapterId: chapter.id,
																articleText: article.content,
															})
														}
													>
														<MessageSquare size={14} aria-hidden="true" />
														{articleAmendments.length > 0
															? `Poprawki (${articleAmendments.length})`
															: "Dodaj poprawkę"}
													</button>
												</div>

												<div className={styles.articleContent}>
													{(() => {
														const lines =
															Array.isArray(article.contentLines) &&
																article.contentLines.length > 0
																? article.contentLines
																: splitContentIntoLines(
																	article.content ||
																	article.text ||
																	article.body ||
																	"",
																);

														const meaningfulLines = lines.filter((l) =>
															typeof l === "string"
																? l.trim().length > 0
																: Boolean((l.text && l.text.trim()) || l.marker),
														);

														if (meaningfulLines.length === 0) {
															return (
																<p className={styles.muted}>
																	Brak treści artykułu.
																</p>
															);
														}

														return meaningfulLines.map((line, lineIndex) => {
															if (typeof line === "string") {
																return (
																	<p
																		key={lineIndex}
																		className={styles.articleLine}
																		data-level={1}
																	>
																		{line}
																	</p>
																);
															}
															const level = line.level || 1;
															const marker = line.marker;
															const text = line.text || "";

															const pointKey = `${article.id}__line_${lineIndex}`;
															const pointAmendments =
																amendmentsByKey.get(pointKey) ?? [];
															const isListPoint =
																line.type === "list-item" && marker;

															return (
																<p
																	key={lineIndex}
																	className={styles.articleLine}
																	data-level={level}
																>
																	{marker && (
																		<span className={styles.lineMarker}>
																			{marker}
																		</span>
																	)}{" "}
																	{text}
																	{isListPoint && (
																		<button
																			type="button"
																			title={
																				isAmendmentClosed
																					? "Dodawanie poprawek zablokowane po 30.11.2026, 00:30"
																					: "Dodaj poprawkę do punktu"
																			}
																			className={`${styles.pointAmendBtn} ${pointAmendments.length > 0
																				? styles.pointAmendBtnActive
																				: ""
																				}`}
																			onClick={() =>
																				openAmendmentPanel({
																					type: "point",
																					articleId: article.id,
																					articleNumber: article.number,
																					chapterId: chapter.id,
																					pointIndex: lineIndex,
																					pointMarker: marker,
																					pointText: text,
																				})
																			}
																		>
																			<MessageSquare
																				size={12}
																				aria-hidden="true"
																			/>
																			{pointAmendments.length > 0 && (
																				<span>{pointAmendments.length}</span>
																			)}
																		</button>
																	)}
																</p>
															);
														});
													})()}
												</div>
											</div>
										);
									})}
								</article>
							);
						})}
					</>
				)}
			</section>

			{saveError && <p className={styles.error}>{saveError}</p>}
			{errorMessage && <p className={styles.error}>{errorMessage}</p>}

			{currentUser && (
				<div className={styles.actionsBar}>
					{isEditing ? (
						<>
							<button
								type="button"
								onClick={handleSaveResolution}
								disabled={saving}
								className={styles.btnPrimary}
							>
								<Save size={15} aria-hidden="true" />
								{saving ? "Zapisywanie…" : "Zapisz zmiany"}
							</button>
							<button
								type="button"
								onClick={cancelEditing}
								disabled={saving}
								className={styles.btnOutline}
							>
								<X size={15} aria-hidden="true" />
								Anuluj
							</button>
						</>
					) : (
						<>
							{currentUser.hasSigned ? (
								<button
									type="button"
									onClick={() => {
										setActionType("unsign");
										setShowConfirm(true);
									}}
									className={styles.btnOutline}
								>
									Wycofaj podpis
								</button>
							) : (
								<button
									type="button"
									onClick={() => {
										setActionType("sign");
										setShowConfirm(true);
									}}
									className={styles.btnPrimary}
								>
									Podpisz uchwałę
								</button>
							)}

							{(currentUser.isAuthor || isAdminOrCoordinator) && (
								<button
									type="button"
									onClick={startEditing}
									className={styles.btnOutline}
								>
									<Pencil size={15} aria-hidden="true" />
									Edytuj
								</button>
							)}

							{(currentUser.isAuthor || isAdminOrCoordinator) &&
								resolution.status !== "withdrawn" && (
									<button
										type="button"
										onClick={() => setShowWithdrawConfirm(true)}
										className={styles.btnWarn}
									>
										<Undo2 size={15} aria-hidden="true" />
										Wycofaj uchwałę
									</button>
								)}

							{isAdmin && (
								<button
									type="button"
									onClick={openClubToggle}
									className={styles.btnOutline}
								>
									<Users size={15} aria-hidden="true" />
									{currentIsClub
										? "Ustaw jako osobistą"
										: "Ustaw jako klubową"}
								</button>
							)}

							{(currentUser.isAuthor || isAdmin) && (
								<button
									type="button"
									onClick={() => setShowDeleteConfirm(true)}
									className={styles.btnDanger}
								>
									<Trash2 size={15} aria-hidden="true" />
									Usuń
								</button>
							)}
						</>
					)}
				</div>
			)}

			{panelContext &&
				createPortal(
					<AmendmentPanel
						resolutionId={resolution.id}
						context={panelContext}
						amendments={panelAmendments}
						currentUser={currentUser}
						isClosed={isAmendmentClosed}
						deadline={AMENDMENT_DEADLINE}
						onClose={() => setPanelContext(null)}
						onCreated={fetchResolution}
						onUpdated={fetchResolution}
					/>,
					document.body,
				)}

			{showConfirm &&
				createPortal(
					<div className={styles.modalBackdrop}>
						<div className={styles.modal}>
							<h3 className={styles.modalTitle}>
								{actionType === "sign"
									? "Potwierdź podpis"
									: "Potwierdź wycofanie podpisu"}
							</h3>
							<p className={styles.modalText}>
								{actionType === "sign"
									? `Czy na pewno chcesz podpisać uchwałę „${resolution.title}”?`
									: `Czy na pewno chcesz wycofać swój podpis pod uchwałą „${resolution.title}”?`}
							</p>
							<div className={styles.modalActions}>
								<button
									type="button"
									onClick={handleSignatureAction}
									className={styles.btnPrimary}
								>
									Potwierdź
								</button>
								<button
									type="button"
									onClick={() => setShowConfirm(false)}
									className={styles.btnOutline}
								>
									Anuluj
								</button>
							</div>
						</div>
					</div>,
					document.body,
				)}

			{showWithdrawConfirm &&
				createPortal(
					<div className={styles.modalBackdrop}>
						<div className={styles.modal}>
							<h3 className={styles.modalTitle}>Wycofanie uchwały</h3>
							<p className={styles.modalText}>
								Czy na pewno chcesz wycofać uchwałę „{resolution.title}”? Jej
								status zmieni się na „Wycofana”.
							</p>
							<div className={styles.modalActions}>
								<button
									type="button"
									onClick={handleWithdrawResolution}
									className={styles.btnWarn}
								>
									Wycofaj uchwałę
								</button>
								<button
									type="button"
									onClick={() => setShowWithdrawConfirm(false)}
									className={styles.btnOutline}
								>
									Anuluj
								</button>
							</div>
						</div>
					</div>,
					document.body,
				)}

			{showDeleteConfirm &&
				createPortal(
					<div className={styles.modalBackdrop}>
						<div className={styles.modal}>
							<h3 className={styles.modalTitle}>Usunięcie uchwały</h3>
							<p className={styles.modalText}>
								Czy na pewno chcesz trwale usunąć uchwałę „{resolution.title}”?
								Tej operacji nie można cofnąć.
							</p>
							<div className={styles.modalActions}>
								<button
									type="button"
									onClick={handleDeleteResolution}
									className={styles.btnDanger}
								>
									Usuń uchwałę
								</button>
								<button
									type="button"
									onClick={() => setShowDeleteConfirm(false)}
									className={styles.btnOutline}
								>
									Anuluj
								</button>
							</div>
						</div>
					</div>,
					document.body,
				)}

			{clubToggleOpen &&
				createPortal(
					<div className={styles.modalBackdrop}>
						<div className={styles.modal}>
							<h3 className={styles.modalTitle}>
								{currentIsClub
									? "Zmiana na uchwałę osobistą"
									: "Ustawienie jako uchwała klubowa"}
							</h3>
							<p className={styles.modalText}>
								{currentIsClub
									? `Czy zmienić „${resolution.title}” na uchwałę osobistą?`
									: `Wybierz klub, do którego przypisać uchwałę „${resolution.title}”:`}
							</p>

							{!currentIsClub && (
								<select
									value={selectedClub}
									onChange={(e) => setSelectedClub(e.target.value)}
									className={styles.select}
								>
									{clubsList.map((c) => (
										<option key={c.id ?? c.name} value={c.name}>
											{c.name}
										</option>
									))}
								</select>
							)}

							{clubToggleError && (
								<p className={styles.error}>{clubToggleError}</p>
							)}

							<div className={styles.modalActions}>
								<button
									type="button"
									disabled={clubToggleSaving}
									onClick={() => handleToggleClubStatus(!currentIsClub)}
									className={styles.btnPrimary}
								>
									{clubToggleSaving
										? "Zapisywanie…"
										: currentIsClub
											? "Ustaw jako osobistą"
											: "Ustaw jako klubową"}
								</button>
								<button
									type="button"
									disabled={clubToggleSaving}
									onClick={() => setClubToggleOpen(false)}
									className={styles.btnOutline}
								>
									Anuluj
								</button>
							</div>
						</div>
					</div>,
					document.body,
				)}

			{showSignatures &&
				createPortal(
					<div className={styles.modalBackdrop}>
						<div className={styles.modal}>
							<h3 className={styles.modalTitle}>
								Podpisy pod uchwałą ({signedUsers.length})
							</h3>
							{signedUsers.length === 0 ? (
								<p className={styles.muted}>Brak podpisów.</p>
							) : (
								<ul className={styles.signaturesList}>
									{signedUsers.map((u, idx) => (
										<li key={u.id ?? idx} className={styles.signatureItem}>
											<span>{u.name}</span>
											{u.club && (
												<span className={styles.signatureClub}>{u.club}</span>
											)}
										</li>
									))}
								</ul>
							)}
							<div className={styles.modalActions}>
								<button
									type="button"
									onClick={() => setShowSignatures(false)}
									className={styles.btnOutline}
								>
									Zamknij
								</button>
							</div>
						</div>
					</div>,
					document.body,
				)}
		</div>
	);
}