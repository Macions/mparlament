import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import styles from "./CreateVoting.module.css";
import {
	Eye,
	EyeOff,
	X,
	Plus,
	Check,
	ArrowLeft,
	ArrowRight,
	Trash2,
	Pencil,
	ChevronUp,
	ChevronDown,
	FileText,
	Users,
	Clock,
	Vote,
	RefreshCw,
	UserMinus,
	UserPlus,
} from "lucide-react";

const STATUS_LABEL_MAP = {
	pending: "Oczekująca",
	accepted: "Przyjęta",
	rejected: "Odrzucona",
	withdrawn: "Wycofana",
	active: "Aktywna",
	inactive: "Nieaktywna",
	archived: "Zarchiwizowana",
};

const STATUS_COLOR_MAP = {
	pending: { bg: "#f5ecd7", color: "#7a5514", border: "#e5d4ad" },
	accepted: { bg: "#e7f0e8", color: "#2f5c3a", border: "#c7dec9" },
	rejected: { bg: "#f4e6e2", color: "#8a2f24", border: "#e0c8c1" },
	withdrawn: { bg: "#edeae3", color: "#4d473e", border: "#d9d3c8" },
	active: { bg: "#e7eef6", color: "#264b73", border: "#c5d5e6" },
	inactive: { bg: "#edeae3", color: "#5e574d", border: "#d9d3c8" },
	archived: { bg: "#edeae3", color: "#4d473e", border: "#d9d3c8" },
};

const CATEGORY_LABELS = {
	resolution: "Uchwała",
	amendment: "Poprawka",
	law: "Ustawa",
	budget: "Budżet",
	committee: "Komisja",
	other: "Inne",
};

const STEPS = [
	{ id: 1, title: "Podstawy" },
	{ id: 2, title: "Odbiorcy" },
	{ id: 3, title: "Termin" },
	{ id: 4, title: "Treść i typ" },
	{ id: 5, title: "Podsumowanie" },
];

const getStatusLabel = (status) =>
	STATUS_LABEL_MAP[status] || status || "Nieznany";

const getStatusBadgeStyle = (status) => {
	const c = STATUS_COLOR_MAP[status] || {
		bg: "#edeae3",
		color: "#4d473e",
		border: "#d9d3c8",
	};
	return {
		backgroundColor: c.bg,
		color: c.color,
		borderColor: c.border,
	};
};

function safeGetStorage(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function extractToken() {
	const extract = (val) => {
		if (!val) return null;
		try {
			const parsed = JSON.parse(val);
			if (typeof parsed === "string") return parsed.trim() || null;
			return (
				(typeof parsed?.token === "string" && parsed.token.trim()) ||
				(typeof parsed?.accessToken === "string" && parsed.accessToken.trim()) ||
				null
			);
		} catch {
			return String(val).trim() || null;
		}
	};

	return (
		extract(safeGetStorage("token")) ||
		extract(safeGetStorage("accessToken")) ||
		extract(safeGetStorage("user"))
	);
}

function extractArray(payload, keys = []) {
	if (Array.isArray(payload)) return payload;
	if (!payload || typeof payload !== "object") return [];
	for (const key of ["data", "items", ...keys]) {
		if (Array.isArray(payload[key])) return payload[key];
	}
	const foundArray = Object.values(payload).find((v) => Array.isArray(v));
	return foundArray || [];
}

function normalizeText(value) {
	return String(value || "").trim().toLowerCase();
}

function parseEmailList(raw) {
	return String(raw || "")
		.split(/[\s,;]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

function newQuestionId() {
	return `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function toIsoFromLocalInput(localValue) {
	if (!localValue || typeof localValue !== "string") return null;
	const parsed = new Date(localValue);
	return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toLocalInputValue(rawDate) {
	if (!rawDate) return "";
	const d = new Date(rawDate);
	if (Number.isNaN(d.getTime()) || d.getTime() <= 0) return "";
	const offsetMs = d.getTimezoneOffset() * 60000;
	return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

function extractVoteRecord(payload) {
	if (!payload || typeof payload !== "object") return null;
	if (payload.voting && typeof payload.voting === "object") return payload.voting;
	if (payload.vote && typeof payload.vote === "object") return payload.vote;
	if (payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)) {
		return payload.data;
	}
	return payload;
}

export default function CreateVoting() {
	const navigate = useNavigate();
	const { id: votingId } = useParams();
	const isEditMode = Boolean(votingId);

	const fileInputRef = useRef(null);
	const [token] = useState(() => extractToken());

	const authHeaders = useMemo(
		() => ({
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		}),
		[token],
	);

	const authHeadersRef = useRef(authHeaders);
	authHeadersRef.current = authHeaders;

	const [currentStep, setCurrentStep] = useState(1);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [submitError, setSubmitError] = useState("");
	const [loadError, setLoadError] = useState("");
	const [loading, setLoading] = useState(true);
	const [existingVotings, setExistingVotings] = useState([]);

	const [formData, setFormData] = useState({
		title: "",
		description: "",
		category: "",
		votingMode: "single",
		question: "",
		questions: [],
		recipientsType: "all",
		selectedSessionId: "",
		selectedGroups: [],
		selectedMembers: [],
		startDateTime: "",
		endDateTime: "",
		durationType: "datetime",
		durationDays: 0,
		durationHours: 2,
		durationMinutes: 0,
		linkedItemType: "none",
		linkedItemId: "",
		attachments: [],
		applicant: "",
		managers: [],
		isAnonymous: false,
	});

	const [sessions, setSessions] = useState([]);
	const [presentCandidates, setPresentCandidates] = useState([]);
	const [loadingPresent, setLoadingPresent] = useState(false);
	const [presentError, setPresentError] = useState("");

	const [groups, setGroups] = useState([]);
	const [members, setMembers] = useState([]);
	const [resolutions, setResolutions] = useState([]);
	const [amendments, setAmendments] = useState([]);
	const [users, setUsers] = useState([]);

	const usersRef = useRef(users);
	usersRef.current = users;

	const [errors, setErrors] = useState({});
	const [groupSearch, setGroupSearch] = useState("");
	const [resolutionSearch, setResolutionSearch] = useState("");
	const [managerSearch, setManagerSearch] = useState("");

	const [memberEmailsInput, setMemberEmailsInput] = useState("");
	const [unmatchedEmails, setUnmatchedEmails] = useState([]);
	const [addedFeedback, setAddedFeedback] = useState("");

	const [selectedResolution, setSelectedResolution] = useState("");
	const [selectedAmendment, setSelectedAmendment] = useState("");

	const [editingQuestionId, setEditingQuestionId] = useState(null);
	const [questionDraft, setQuestionDraft] = useState({
		text: "",
		linkedItemType: "none",
		linkedItemId: "",
		resolutionId: "",
	});
	const [questionErrors, setQuestionErrors] = useState({});

	const resolveAttendanceUserId = useCallback((row, usersList) => {
		if (row?.userId != null) return row.userId;
		if (row?.user?.id != null) return row.user.id;

		const sourceUsers = Array.isArray(usersList) ? usersList : [];
		const rowEmail = normalizeText(row?.email || row?.user?.email);
		if (rowEmail) {
			const byEmail = sourceUsers.find((u) => {
				const fields = [u.email, u.mail, u.username]
					.filter(Boolean)
					.map(normalizeText);
				return fields.includes(rowEmail);
			});
			if (byEmail) return byEmail.id;
		}

		const rowName = normalizeText(row?.name || row?.user?.name);
		if (rowName) {
			const byName = sourceUsers.find(
				(u) => normalizeText(u.name) === rowName,
			);
			if (byName) return byName.id;
		}

		return null;
	}, []);

	const loadPresentForSession = useCallback(
		async (sessionId, preserveExistingIds = null, usersOverride = null) => {
			if (!sessionId) {
				setPresentCandidates([]);
				setPresentError("");
				return;
			}

			setLoadingPresent(true);
			setPresentError("");

			try {
				const res = await fetch(
					`/api/attendance?sessionId=${encodeURIComponent(sessionId)}`,
					{ headers: authHeadersRef.current },
				);

				if (!res.ok) {
					const data = await res.json().catch(() => ({}));
					throw new Error(
						data.message || `Nie udało się pobrać frekwencji (${res.status}).`,
					);
				}

				const data = await res.json().catch(() => ({}));
				const rawRows = Array.isArray(data?.rows)
					? data.rows
					: extractArray(data, ["rows", "attendance"]);

				const presentOnly = rawRows.filter(
					(r) => r.status === "present" || r.status === "late",
				);

				const effectiveUsers = usersOverride ?? usersRef.current;

				const mapped = presentOnly
					.map((r, index) => {
						const resolvedId = resolveAttendanceUserId(r, effectiveUsers);
						const fallbackId = resolvedId ?? r.id ?? `att_${index}`;
						return {
							id: fallbackId,
							hasSystemUserId: resolvedId != null,
							name:
								r.name ||
								r.user?.name ||
								r.email ||
								`Użytkownik #${fallbackId}`,
							club: r.club || r.user?.club || "",
							status: r.status,
						};
					})
					.filter((item) => item.hasSystemUserId);

				const uniqueById = [];
				const seen = new Set();
				for (const item of mapped) {
					if (!seen.has(item.id)) {
						seen.add(item.id);
						uniqueById.push(item);
					}
				}

				setPresentCandidates(uniqueById);
				setFormData((prev) => ({
					...prev,
					selectedMembers: Array.isArray(preserveExistingIds)
						? preserveExistingIds
						: uniqueById.map((u) => u.id),
				}));
				setErrors((prev) => ({ ...prev, recipients: undefined }));
			} catch (err) {
				setPresentError(
					err.message || "Błąd podczas pobierania listy obecnych.",
				);
				setPresentCandidates([]);
				if (!Array.isArray(preserveExistingIds)) {
					setFormData((prev) => ({ ...prev, selectedMembers: [] }));
				}
			} finally {
				setLoadingPresent(false);
			}
		},
		[resolveAttendanceUserId],
	);

	const loadPresentRef = useRef(loadPresentForSession);
	loadPresentRef.current = loadPresentForSession;

	useEffect(() => {
		let active = true;
		const headers = authHeadersRef.current;

		async function fetchInitialData() {
			setLoading(true);
			setLoadError("");

			try {
				const requests = [
					fetch("/api/groups", { headers }),
					fetch("/api/members", { headers }),
					fetch("/api/users", { headers }),
					fetch("/api/resolutions", { headers }),
					fetch("/api/amendments", { headers }),
					fetch("/api/sessions", { headers }),
					fetch("/api/votings", { headers }),
				];

				if (isEditMode && votingId) {
					requests.push(
						fetch(`/api/votings/${encodeURIComponent(votingId)}`, {
							headers,
						}),
					);
				}

				const [
					groupsRes,
					membersRes,
					usersRes,
					resolutionsRes,
					amendmentsRes,
					sessionsRes,
					votingsListRes,
					votingRes,
				] = await Promise.all(requests);

				let loadedUsers = [];
				let loadedAmendments = [];
				let loadedSessions = [];

				if (groupsRes.ok) {
					const d = await groupsRes.json().catch(() => ({}));
					if (active) setGroups(extractArray(d, ["groups"]));
				}
				if (membersRes.ok) {
					const d = await membersRes.json().catch(() => ({}));
					if (active) setMembers(extractArray(d, ["members"]));
				}
				if (usersRes.ok) {
					const d = await usersRes.json().catch(() => ({}));
					loadedUsers = extractArray(d, ["users"]);
					if (active) setUsers(loadedUsers);
				}
				if (resolutionsRes.ok) {
					const d = await resolutionsRes.json().catch(() => ({}));
					if (active) setResolutions(extractArray(d, ["resolutions"]));
				}
				if (amendmentsRes.ok) {
					const d = await amendmentsRes.json().catch(() => ({}));
					loadedAmendments = extractArray(d, ["amendments"]);
					if (active) setAmendments(loadedAmendments);
				}
				if (votingsListRes?.ok) {
					const d = await votingsListRes.json().catch(() => ({}));
					if (active) setExistingVotings(extractArray(d, ["votings"]));
				}
				if (sessionsRes.ok) {
					const d = await sessionsRes.json().catch(() => ({}));
					loadedSessions = extractArray(d, ["sessions"]);
				} else {
					const coordRes = await fetch("/api/coordination/sessions", {
						headers,
					});
					if (coordRes.ok) {
						const d = await coordRes.json().catch(() => ({}));
						loadedSessions = extractArray(d, ["sessions"]);
					}
				}

				if (active) setSessions(loadedSessions);

				if (isEditMode && votingRes) {
					if (!votingRes.ok) {
						const errData = await votingRes.json().catch(() => ({}));
						throw new Error(
							errData.message ||
							`Nie udało się pobrać głosowania do edycji (${votingRes.status}).`,
						);
					}

					const rawVoting = await votingRes.json().catch(() => ({}));
					const vote = extractVoteRecord(rawVoting);
					if (!vote) {
						throw new Error("Nieprawidłowy format danych głosowania.");
					}

					const startRaw =
						vote.startTime ??
						vote.startDateTime ??
						vote.startsAt ??
						vote.start_time ??
						vote.start_at ??
						"";
					const endRaw =
						vote.endTime ??
						vote.endDateTime ??
						vote.endsAt ??
						vote.end_time ??
						vote.end_at ??
						"";

					const rawRecipientsType =
						vote.recipientsType ?? vote.recipients_type ?? "all";
					const normalizedRecipientsType = [
						"all",
						"groups",
						"individual",
						"session_present",
					].includes(rawRecipientsType)
						? rawRecipientsType
						: "all";

					const rawGroups = Array.isArray(vote.selectedGroups)
						? vote.selectedGroups
						: Array.isArray(vote.groups)
							? vote.groups
							: [];

					const rawMembers = Array.isArray(vote.selectedMembers)
						? vote.selectedMembers
						: Array.isArray(vote.members)
							? vote.members
							: Array.isArray(vote.recipients)
								? vote.recipients
								: [];

					const rawSessionId =
						vote.sessionId ??
						vote.session_id ??
						(loadedSessions[0] ? String(loadedSessions[0].id) : "");

					const rawLinkedType =
						vote.linkedItemType ?? vote.linked_item_type ?? "none";
					const rawLinkedId =
						vote.linkedItemId ?? vote.linked_item_id ?? "";

					let inferredResolutionId = "";
					let inferredAmendmentId = "";

					if (rawLinkedType === "resolution" && rawLinkedId) {
						inferredResolutionId = String(rawLinkedId);
					} else if (rawLinkedType === "amendment" && rawLinkedId) {
						inferredAmendmentId = String(rawLinkedId);
						const foundAmd = loadedAmendments.find(
							(a) => String(a.id) === String(rawLinkedId),
						);
						if (foundAmd) {
							inferredResolutionId = String(
								foundAmd.resolutionId ?? foundAmd.resolution_id ?? "",
							);
						}
					}

					const normalizedQuestions = Array.isArray(vote.questions)
						? vote.questions.map((q, idx) => ({
							id: q.id || `q_edit_${idx}`,
							text: q.text || q.title || "",
							linkedItemType:
								q.linkedItemType || q.linked_item_type || "none",
							linkedItemId: String(q.linkedItemId ?? q.linked_item_id ?? ""),
							resolutionId: String(q.resolutionId ?? q.resolution_id ?? ""),
						}))
						: [];

					if (active) {
						setSelectedResolution(inferredResolutionId);
						setSelectedAmendment(inferredAmendmentId);

						setFormData({
							title: vote.title || "",
							description: vote.description || "",
							category: vote.category || "",
							votingMode:
								vote.votingMode === "batch" || vote.voting_mode === "batch"
									? "batch"
									: "single",
							question:
								vote.question ||
								vote.questionText ||
								vote.question_text ||
								"",
							questions: normalizedQuestions,
							recipientsType: normalizedRecipientsType,
							selectedSessionId: rawSessionId ? String(rawSessionId) : "",
							selectedGroups: rawGroups,
							selectedMembers: rawMembers,
							startDateTime: toLocalInputValue(startRaw),
							endDateTime: toLocalInputValue(endRaw),
							durationType:
								vote.durationType === "duration" ? "duration" : "datetime",
							durationDays: Number(vote.durationDays) || 0,
							durationHours: Number(vote.durationHours) || 2,
							durationMinutes: Number(vote.durationMinutes) || 0,
							linkedItemType: rawLinkedType,
							linkedItemId: rawLinkedId ? String(rawLinkedId) : "",
							attachments: Array.isArray(vote.attachments)
								? vote.attachments
								: [],
							applicant: vote.applicant || "",
							managers: Array.isArray(vote.managers) ? vote.managers : [],
							isAnonymous: Boolean(vote.isAnonymous ?? vote.anonymous ?? false),
						});
					}

					if (
						normalizedRecipientsType === "session_present" &&
						rawSessionId &&
						active
					) {
						await loadPresentRef.current(
							String(rawSessionId),
							rawMembers,
							loadedUsers,
						);
					}
				} else if (loadedSessions.length > 0 && active) {
					setFormData((prev) => ({
						...prev,
						selectedSessionId:
							prev.selectedSessionId || String(loadedSessions[0].id),
					}));
				}

				if (!groupsRes.ok && !membersRes.ok && !usersRes.ok && active) {
					setLoadError(
						"Nie udało się pobrać części danych z serwera. Sprawdź połączenie lub uprawnienia.",
					);
				}
			} catch (err) {
				if (active) {
					setLoadError(err.message || "Błąd podczas ładowania danych.");
				}
			} finally {
				setLoading(false);
			}
		}

		fetchInitialData();
		return () => {
			active = false;
		};
	}, [isEditMode, votingId]);

	const computedEndDate = useMemo(() => {
		if (!formData.startDateTime) return null;
		const start = new Date(formData.startDateTime);
		if (Number.isNaN(start.getTime())) return null;

		if (formData.durationType === "datetime") {
			if (!formData.endDateTime) return null;
			const end = new Date(formData.endDateTime);
			return Number.isNaN(end.getTime()) ? null : end;
		}

		const totalMinutes =
			(Number(formData.durationDays) || 0) * 1440 +
			(Number(formData.durationHours) || 0) * 60 +
			(Number(formData.durationMinutes) || 0);

		if (totalMinutes <= 0) return null;
		return new Date(start.getTime() + totalMinutes * 60 * 1000);
	}, [
		formData.startDateTime,
		formData.endDateTime,
		formData.durationType,
		formData.durationDays,
		formData.durationHours,
		formData.durationMinutes,
	]);

	const getPendingAmendmentsForResolution = (resolutionId) => {
		if (!resolutionId) return [];
		return amendments.filter(
			(a) =>
				String(a.resolutionId ?? a.resolution_id) === String(resolutionId) &&
				(!a.status || a.status === "pending"),
		);
	};

	const amendmentIdsWithVoting = useMemo(() => {
		const ids = new Set();
		for (const v of existingVotings) {
			if (isEditMode && votingId && String(v.id) === String(votingId)) continue;

			const linkedType = v.linkedItemType ?? v.linked_item_type;
			const linkedId = v.linkedItemId ?? v.linked_item_id;
			if (linkedType === "amendment" && linkedId != null && linkedId !== "") {
				ids.add(String(linkedId));
			}

			if (Array.isArray(v.questions)) {
				for (const q of v.questions) {
					const qType = q.linkedItemType ?? q.linked_item_type;
					const qId = q.linkedItemId ?? q.linked_item_id;
					if (qType === "amendment" && qId != null && qId !== "") {
						ids.add(String(qId));
					}
				}
			}
		}
		return ids;
	}, [existingVotings, isEditMode, votingId]);

	const hasAmendmentVoting = useCallback(
		(amd) => {
			if (!amd) return false;
			if (amendmentIdsWithVoting.has(String(amd.id))) return true;
			return Boolean(
				amd.votingId != null ||
				amd.voting_id != null ||
				amd.hasVoting === true ||
				amd.has_voting === true ||
				Number(amd.votesCount ?? amd.votes_count ?? 0) > 0 ||
				(Array.isArray(amd.votings) && amd.votings.length > 0),
			);
		},
		[amendmentIdsWithVoting],
	);
	const filteredGroups = useMemo(() => {
		const q = groupSearch.trim().toLowerCase();
		if (!q) return groups;
		return groups.filter((g) =>
			String(g.name || "")
				.toLowerCase()
				.includes(q),
		);
	}, [groups, groupSearch]);

	const filteredResolutions = useMemo(() => {
		const q = resolutionSearch.trim().toLowerCase();
		if (!q) return resolutions;
		return resolutions.filter((r) =>
			String(r.title || "")
				.toLowerCase()
				.includes(q),
		);
	}, [resolutions, resolutionSearch]);

	const filteredManagers = useMemo(() => {
		const q = managerSearch.trim().toLowerCase();
		if (!q) return users;
		return users.filter(
			(u) =>
				String(u.name || "")
					.toLowerCase()
					.includes(q) ||
				String(u.email || "")
					.toLowerCase()
					.includes(q) ||
				String(u.role || "")
					.toLowerCase()
					.includes(q),
		);
	}, [users, managerSearch]);

	const validateStep = (step) => {
		const nextErrors = {};

		if (step === 1) {
			if (!formData.title.trim()) {
				nextErrors.title = "Podaj tytuł głosowania.";
			}
			if (!formData.category) {
				nextErrors.category = "Wybierz kategorię.";
			}
			if (!formData.votingMode) {
				nextErrors.votingMode = "Wybierz tryb głosowania.";
			}
		}

		if (step === 2) {
			if (
				formData.recipientsType === "groups" &&
				formData.selectedGroups.length === 0
			) {
				nextErrors.recipients = "Wybierz co najmniej jedną grupę lub komisję.";
			}
			if (
				formData.recipientsType === "individual" &&
				formData.selectedMembers.length === 0
			) {
				nextErrors.recipients =
					"Dodaj co najmniej jedną osobę po adresie e-mail.";
			}
			if (formData.recipientsType === "session_present") {
				if (!formData.selectedSessionId) {
					nextErrors.recipients = "Wybierz posiedzenie.";
				} else if (formData.selectedMembers.length === 0) {
					nextErrors.recipients =
						"Lista uprawnionych obecnych jest pusta. Pobierz obecnych lub przywróć osoby.";
				}
			}
		}

		if (step === 3) {
			if (
				formData.durationType === "datetime" &&
				formData.startDateTime &&
				formData.endDateTime &&
				new Date(formData.endDateTime) <= new Date(formData.startDateTime)
			) {
				nextErrors.endDateTime =
					"Data zakończenia musi być późniejsza niż data rozpoczęcia.";
			}
		}

		if (step === 4) {
			if (formData.votingMode === "single") {
				if (!formData.question.trim()) {
					nextErrors.question = "Wpisz treść pytania do zagłosowania.";
				}
				if (formData.linkedItemType === "resolution" && !formData.linkedItemId) {
					nextErrors.linkedItem = "Wybierz uchwałę z listy.";
				}
				if (formData.linkedItemType === "amendment") {
					if (!selectedResolution) {
						nextErrors.linkedItem = "Najpierw wybierz uchwałę.";
					} else if (!formData.linkedItemId) {
						nextErrors.linkedItem = "Wybierz poprawkę przypisaną do uchwały.";
					}
				}
			} else {
				if (!formData.questions || formData.questions.length === 0) {
					nextErrors.questions =
						"Dodaj co najmniej jedno pytanie do głosowania zbiorczego.";
				}
			}
		}

		setErrors(nextErrors);
		return Object.keys(nextErrors).length === 0;
	};

	const goToStep = (targetStep) => {
		setSubmitError("");
		if (targetStep <= currentStep) {
			setCurrentStep(targetStep);
			return;
		}
		for (let s = currentStep; s < targetStep; s += 1) {
			if (!validateStep(s)) {
				setCurrentStep(s);
				return;
			}
		}
		setCurrentStep(targetStep);
	};

	const handleNextStep = () => {
		setSubmitError("");
		if (validateStep(currentStep)) {
			setCurrentStep((prev) => Math.min(prev + 1, 5));
		}
	};

	const handlePrevStep = () => {
		setSubmitError("");
		setCurrentStep((prev) => Math.max(prev - 1, 1));
	};

	const handleRecipientsTypeChange = (type) => {
		setPresentError("");
		setErrors((prev) => ({ ...prev, recipients: undefined }));

		if (type === "session_present") {
			const defaultSession =
				formData.selectedSessionId || (sessions[0] ? String(sessions[0].id) : "");
			setFormData((prev) => ({
				...prev,
				recipientsType: type,
				selectedSessionId: defaultSession,
				selectedGroups: [],
				selectedMembers: [],
			}));
			setPresentCandidates([]);
			if (defaultSession) {
				loadPresentForSession(defaultSession);
			}
			return;
		}

		setFormData((prev) => ({
			...prev,
			recipientsType: type,
			selectedGroups: [],
			selectedMembers: [],
		}));
		setPresentCandidates([]);
		setMemberEmailsInput("");
		setUnmatchedEmails([]);
		setAddedFeedback("");
	};

	const handleSessionChange = (sessionId) => {
		setFormData((prev) => ({
			...prev,
			selectedSessionId: sessionId,
			selectedMembers: [],
		}));
		setPresentCandidates([]);
		if (sessionId) {
			loadPresentForSession(sessionId);
		}
	};

	const handleTogglePresentCandidate = (userId) => {
		setFormData((prev) => {
			const exists = prev.selectedMembers.includes(userId);
			return {
				...prev,
				selectedMembers: exists
					? prev.selectedMembers.filter((id) => id !== userId)
					: [...prev.selectedMembers, userId],
			};
		});
		setErrors((prev) => ({ ...prev, recipients: undefined }));
	};

	const handleGroupToggle = (groupId) => {
		setFormData((prev) => {
			const exists = prev.selectedGroups.includes(groupId);
			return {
				...prev,
				selectedGroups: exists
					? prev.selectedGroups.filter((id) => id !== groupId)
					: [...prev.selectedGroups, groupId],
			};
		});
		setErrors((prev) => ({ ...prev, recipients: undefined }));
	};

	const findUserByEmail = (email) => {
		const target = normalizeText(email);
		return users.find((u) => {
			const fields = [u.email, u.mail, u.username]
				.filter(Boolean)
				.map(normalizeText);
			return fields.includes(target);
		});
	};

	const handleAddMembersFromEmails = () => {
		const parsed = parseEmailList(memberEmailsInput);
		if (parsed.length === 0) return;

		const matchedIds = [];
		const missing = [];

		for (const rawEmail of parsed) {
			const user = findUserByEmail(rawEmail);
			if (user) {
				matchedIds.push(user.id);
			} else {
				missing.push(rawEmail);
			}
		}

		setFormData((prev) => {
			const uniqueIds = Array.from(
				new Set([...prev.selectedMembers, ...matchedIds]),
			);
			return { ...prev, selectedMembers: uniqueIds };
		});

		setUnmatchedEmails(missing);
		setMemberEmailsInput("");
		setAddedFeedback(
			matchedIds.length > 0
				? `Dopasowano użytkowników: ${matchedIds.length}.`
				: "",
		);
		setErrors((prev) => ({ ...prev, recipients: undefined }));
	};

	const handleRemoveMember = (memberId) => {
		setFormData((prev) => ({
			...prev,
			selectedMembers: prev.selectedMembers.filter((id) => id !== memberId),
		}));
	};

	const getUserLabel = (userId) => {
		const u = users.find((item) => item.id === userId);
		if (u) {
			return u.email
				? `${u.name || u.username} (${u.email})`
				: u.name || u.username;
		}
		const cand = presentCandidates.find((item) => item.id === userId);
		if (cand) return cand.name;
		return `Użytkownik #${userId}`;
	};

	const handleLinkedItemTypeChange = (type) => {
		setFormData((prev) => ({
			...prev,
			linkedItemType: type,
			linkedItemId: "",
		}));
		setSelectedResolution("");
		setSelectedAmendment("");
		setErrors((prev) => ({ ...prev, linkedItem: undefined }));
	};

	const handleSingleResolutionPick = (resolutionId) => {
		const idStr = String(resolutionId);
		setSelectedResolution(idStr);
		setSelectedAmendment("");
		setErrors((prev) => ({ ...prev, linkedItem: undefined }));

		if (formData.linkedItemType === "resolution") {
			setFormData((prev) => ({
				...prev,
				linkedItemType: "resolution",
				linkedItemId: idStr,
			}));
		} else {
			setFormData((prev) => ({
				...prev,
				linkedItemId: "",
			}));
		}
	};

	const handleSingleAmendmentPick = (amendmentId) => {
		const idStr = String(amendmentId);
		setSelectedAmendment(idStr);
		setFormData((prev) => ({
			...prev,
			linkedItemType: "amendment",
			linkedItemId: idStr,
		}));
		setErrors((prev) => ({ ...prev, linkedItem: undefined }));
	};

	const resetQuestionDraft = () => {
		setEditingQuestionId(null);
		setQuestionDraft({
			text: "",
			linkedItemType: "none",
			linkedItemId: "",
			resolutionId: "",
		});
		setQuestionErrors({});
	};

	const validateQuestionDraft = () => {
		const qErr = {};
		if (!questionDraft.text.trim()) {
			qErr.text = "Wpisz treść pytania.";
		}
		if (
			questionDraft.linkedItemType === "resolution" &&
			!questionDraft.linkedItemId
		) {
			qErr.linkedItem = "Wybierz uchwałę dla tego pytania.";
		}
		if (questionDraft.linkedItemType === "amendment") {
			if (!questionDraft.resolutionId) {
				qErr.linkedItem = "Najpierw wybierz uchwałę.";
			} else if (!questionDraft.linkedItemId) {
				qErr.linkedItem = "Wybierz poprawkę dla tego pytania.";
			}
		}
		setQuestionErrors(qErr);
		return Object.keys(qErr).length === 0;
	};

	const handleSaveQuestion = () => {
		if (!validateQuestionDraft()) return;

		const entry = {
			id: editingQuestionId || newQuestionId(),
			text: questionDraft.text.trim(),
			linkedItemType: questionDraft.linkedItemType,
			linkedItemId:
				questionDraft.linkedItemType === "none"
					? ""
					: String(questionDraft.linkedItemId),
			resolutionId:
				questionDraft.linkedItemType === "amendment"
					? String(questionDraft.resolutionId)
					: "",
		};

		setFormData((prev) => {
			if (editingQuestionId) {
				return {
					...prev,
					questions: prev.questions.map((q) =>
						q.id === editingQuestionId ? entry : q,
					),
				};
			}
			return {
				...prev,
				questions: [...prev.questions, entry],
			};
		});

		resetQuestionDraft();
		setErrors((prev) => ({ ...prev, questions: undefined }));
	};

	const handleStartEditQuestion = (q) => {
		setEditingQuestionId(q.id);
		setQuestionDraft({
			text: q.text,
			linkedItemType: q.linkedItemType || "none",
			linkedItemId: q.linkedItemId || "",
			resolutionId: q.resolutionId || "",
		});
		setQuestionErrors({});
	};

	const handleDeleteQuestion = (qId) => {
		setFormData((prev) => ({
			...prev,
			questions: prev.questions.filter((q) => q.id !== qId),
		}));
		if (editingQuestionId === qId) {
			resetQuestionDraft();
		}
	};
	const getPendingAmendmentsCountForResolution = useCallback(
		(resolutionId) => {
			if (!resolutionId) return 0;
			return amendments.filter(
				(a) =>
					String(a.resolutionId ?? a.resolution_id) === String(resolutionId) &&
					(!a.status || a.status === "pending"),
			).length;
		},
		[amendments],
	);

	const groupedResolutionsBySession = useMemo(() => {
		const sessionMap = new Map();
		for (const s of sessions) {
			sessionMap.set(
				String(s.id),
				s.title || s.name || s.city || `Posiedzenie #${s.id}`,
			);
		}

		const buckets = new Map();
		for (const r of filteredResolutions) {
			const rawSessId =
				r.sessionId ?? r.session_id ?? r.session?.id ?? "bez_posiedzenia";
			const sessKey = String(rawSessId || "bez_posiedzenia");
			const sessLabel =
				r.session?.title ||
				r.session?.name ||
				r.sessionTitle ||
				sessionMap.get(sessKey) ||
				(sessKey === "bez_posiedzenia"
					? "Bez przypisanego posiedzenia"
					: `Posiedzenie #${sessKey}`);

			if (!buckets.has(sessKey)) {
				buckets.set(sessKey, {
					sessionKey: sessKey,
					sessionTitle: sessLabel,
					items: [],
				});
			}

			buckets.get(sessKey).items.push({
				...r,
				pendingCount: getPendingAmendmentsCountForResolution(r.id),
			});
		}

		const groupsArr = Array.from(buckets.values()).map((grp) => {
			const sortedItems = [...grp.items].sort(
				(a, b) => b.pendingCount - a.pendingCount,
			);
			const maxPending = sortedItems.reduce(
				(acc, item) => Math.max(acc, item.pendingCount),
				0,
			);
			const totalPending = sortedItems.reduce(
				(acc, item) => acc + item.pendingCount,
				0,
			);
			return {
				...grp,
				items: sortedItems,
				maxPending,
				totalPending,
			};
		});

		return groupsArr.sort(
			(a, b) => b.maxPending - a.maxPending || b.totalPending - a.totalPending,
		);
	}, [filteredResolutions, sessions, getPendingAmendmentsCountForResolution]);
	const handleMoveQuestion = (qId, dir) => {
		setFormData((prev) => {
			const idx = prev.questions.findIndex((q) => q.id === qId);
			if (idx === -1) return prev;
			const nextIdx = dir === "up" ? idx - 1 : idx + 1;
			if (nextIdx < 0 || nextIdx >= prev.questions.length) return prev;
			const copy = [...prev.questions];
			[copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
			return { ...prev, questions: copy };
		});
	};

	const handleManagerToggle = (userId) => {
		setFormData((prev) => {
			const exists = prev.managers.includes(userId);
			return {
				...prev,
				managers: exists
					? prev.managers.filter((id) => id !== userId)
					: [...prev.managers, userId],
			};
		});
	};

	const handleFilesChange = (e) => {
		const files = Array.from(e.target.files || []);
		if (files.length === 0) return;
		setFormData((prev) => ({
			...prev,
			attachments: [...prev.attachments, ...files],
		}));
		e.target.value = "";
	};

	const handleRemoveAttachment = (index) => {
		setFormData((prev) => ({
			...prev,
			attachments: prev.attachments.filter((_, idx) => idx !== index),
		}));
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		setSubmitError("");

		for (let s = 1; s <= 4; s += 1) {
			if (!validateStep(s)) {
				setCurrentStep(s);
				return;
			}
		}

		setIsSubmitting(true);
		try {
			const startIso = formData.startDateTime
				? toIsoFromLocalInput(formData.startDateTime)
				: null;
			const endIso = computedEndDate
				? computedEndDate.toISOString()
				: formData.endDateTime
					? toIsoFromLocalInput(formData.endDateTime)
					: null;

			if (formData.startDateTime && !startIso) {
				throw new Error("Nieprawidłowa data rozpoczęcia głosowania.");
			}
			if (formData.endDateTime && !endIso) {
				throw new Error("Nieprawidłowa data zakończenia głosowania.");
			}

			const isExplicitMemberList =
				formData.recipientsType === "individual" ||
				formData.recipientsType === "session_present";

			const singleQuestionText =
				formData.votingMode === "single" ? formData.question.trim() : "";

			const payload = {
				title: formData.title.trim(),
				description: formData.description.trim(),
				category: formData.category,
				votingMode: formData.votingMode,
				question: singleQuestionText,
				questionText: singleQuestionText,
				questions: formData.votingMode === "batch" ? formData.questions : [],
				recipientsType: formData.recipientsType,
				sessionId:
					formData.recipientsType === "session_present" &&
						formData.selectedSessionId
						? Number(formData.selectedSessionId) || formData.selectedSessionId
						: null,
				selectedGroups:
					formData.recipientsType === "groups" ? formData.selectedGroups : [],
				selectedMembers: isExplicitMemberList ? formData.selectedMembers : [],
				startTime: startIso,
				endTime: endIso,
				startDateTime: startIso,
				endDateTime: endIso,
				startsAt: startIso,
				endsAt: endIso,
				durationType: formData.durationType,
				durationDays: Number(formData.durationDays) || 0,
				durationHours: Number(formData.durationHours) || 0,
				durationMinutes: Number(formData.durationMinutes) || 0,
				linkedItemType:
					formData.votingMode === "single" ? formData.linkedItemType : "none",
				linkedItemId:
					formData.votingMode === "single" && formData.linkedItemType !== "none"
						? formData.linkedItemId
						: null,
				applicant: formData.applicant.trim() || null,
				managers: formData.managers,
				isAnonymous: Boolean(formData.isAnonymous),
			};

			let res;
			if (isEditMode && votingId) {
				const editUrl = `/api/votings/${encodeURIComponent(votingId)}`;
				res = await fetch(editUrl, {
					method: "PUT",
					headers: authHeadersRef.current,
					body: JSON.stringify(payload),
				});
				if (res.status === 405 || res.status === 404) {
					res = await fetch(editUrl, {
						method: "PATCH",
						headers: authHeadersRef.current,
						body: JSON.stringify(payload),
					});
				}
			} else {
				res = await fetch("/api/votings", {
					method: "POST",
					headers: authHeadersRef.current,
					body: JSON.stringify(payload),
				});
			}

			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(
					data.message ||
					(isEditMode
						? "Nie udało się zapisać zmian w głosowaniu."
						: "Nie udało się utworzyć głosowania."),
				);
			}

			navigate("/glosowania");
		} catch (err) {
			setSubmitError(err.message || "Wystąpił błąd podczas zapisu.");
		} finally {
			setIsSubmitting(false);
		}
	};

	const getRecipientsPreviewLabel = () => {
		if (formData.recipientsType === "all") return "Wszyscy uprawnieni";
		if (formData.recipientsType === "groups") {
			return `Grupy: ${formData.selectedGroups.length}`;
		}
		if (formData.recipientsType === "session_present") {
			return `Obecni uprawnieni: ${formData.selectedMembers.length}`;
		}
		return `Osoby: ${formData.selectedMembers.length}`;
	};

	const renderStep1 = () => (
		<div className={styles.card}>
			<div className={styles.cardHead}>
				<h2>Podstawowe informacje</h2>
				<p>Określ tryb głosowania, tytuł, kategorię oraz krótki opis.</p>
			</div>

			<div className={styles.field}>
				<span className={styles.label}>Tryb głosowania *</span>
				<div className={styles.choiceGrid}>
					<button
						type="button"
						className={`${styles.choiceCard} ${formData.votingMode === "single" ? styles.choiceCardActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, votingMode: "single" }))
						}
					>
						<span className={styles.choiceTitle}>Głosowanie pojedyncze</span>
						<span className={styles.choiceDesc}>
							Jedna decyzja, uchwała lub poprawka poddawana głosowaniu.
						</span>
					</button>

					<button
						type="button"
						className={`${styles.choiceCard} ${formData.votingMode === "batch" ? styles.choiceCardActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, votingMode: "batch" }))
						}
					>
						<span className={styles.choiceTitle}>Głosowanie zbiorcze</span>
						<span className={styles.choiceDesc}>
							Zestaw uporządkowanych pytań głosowanych w jednej sesji.
						</span>
					</button>
				</div>
				{errors.votingMode && (
					<span className={styles.error}>{errors.votingMode}</span>
				)}
			</div>

			<div className={styles.field}>
				<label htmlFor="cv-title" className={styles.label}>
					Tytuł głosowania *
				</label>
				<input
					id="cv-title"
					type="text"
					className={`${styles.input} ${errors.title ? styles.hasError : ""}`}
					value={formData.title}
					onChange={(e) => {
						setFormData((prev) => ({ ...prev, title: e.target.value }));
						setErrors((prev) => ({ ...prev, title: undefined }));
					}}
					placeholder="Np. Przyjęcie porządku obrad lub poprawki nr 3"
				/>
				{errors.title && <span className={styles.error}>{errors.title}</span>}
			</div>

			<div className={styles.row2}>
				<div className={styles.field}>
					<label htmlFor="cv-category" className={styles.label}>
						Kategoria *
					</label>
					<select
						id="cv-category"
						className={`${styles.select} ${errors.category ? styles.hasError : ""}`}
						value={formData.category}
						onChange={(e) => {
							setFormData((prev) => ({ ...prev, category: e.target.value }));
							setErrors((prev) => ({ ...prev, category: undefined }));
						}}
					>
						<option value="">— Wybierz kategorię —</option>
						{Object.entries(CATEGORY_LABELS).map(([val, label]) => (
							<option key={val} value={val}>
								{label}
							</option>
						))}
					</select>
					{errors.category && (
						<span className={styles.error}>{errors.category}</span>
					)}
				</div>

				<div className={styles.field}>
					<label htmlFor="cv-applicant" className={styles.label}>
						Wnioskodawca (opcjonalnie)
					</label>
					<input
						id="cv-applicant"
						type="text"
						className={styles.input}
						value={formData.applicant}
						onChange={(e) =>
							setFormData((prev) => ({ ...prev, applicant: e.target.value }))
						}
						placeholder="Np. Prezydium / Komisja / Klub"
					/>
				</div>
			</div>

			<div className={styles.field}>
				<label htmlFor="cv-description" className={styles.label}>
					Opis i kontekst
				</label>
				<textarea
					id="cv-description"
					className={styles.textarea}
					value={formData.description}
					onChange={(e) =>
						setFormData((prev) => ({ ...prev, description: e.target.value }))
					}
					placeholder="Krótki opis czego dotyczy głosowanie, jakie ma skutki lub na jaki dokument się powołuje…"
				/>
			</div>
		</div>
	);

	const renderStep2 = () => {
		const selectedSet = new Set(formData.selectedMembers);
		const excludedCount = Math.max(
			0,
			presentCandidates.length - formData.selectedMembers.length,
		);

		return (
			<div className={styles.card}>
				<div className={styles.cardHead}>
					<h2>Odbiorcy głosowania</h2>
					<p>Wskaż, kto posiada uprawnienie do oddania głosu.</p>
				</div>

				<div className={styles.field}>
					<span className={styles.label}>Zakres uprawnionych</span>
					<div className={styles.segmented}>
						<button
							type="button"
							className={`${styles.segBtn} ${formData.recipientsType === "all" ? styles.segBtnActive : ""}`}
							onClick={() => handleRecipientsTypeChange("all")}
						>
							Wszyscy uprawnieni
						</button>
						<button
							type="button"
							className={`${styles.segBtn} ${formData.recipientsType === "session_present" ? styles.segBtnActive : ""}`}
							onClick={() => handleRecipientsTypeChange("session_present")}
						>
							Obecni na posiedzeniu
						</button>
						<button
							type="button"
							className={`${styles.segBtn} ${formData.recipientsType === "groups" ? styles.segBtnActive : ""}`}
							onClick={() => handleRecipientsTypeChange("groups")}
						>
							Wybrane grupy / komisje
						</button>
						<button
							type="button"
							className={`${styles.segBtn} ${formData.recipientsType === "individual" ? styles.segBtnActive : ""}`}
							onClick={() => handleRecipientsTypeChange("individual")}
						>
							Wybrane osoby (e-mail)
						</button>
					</div>
					{errors.recipients && (
						<span className={styles.error}>{errors.recipients}</span>
					)}
				</div>

				{formData.recipientsType === "all" && (
					<div className={styles.infoBox}>
						Głosowanie będzie dostępne dla wszystkich aktywnych uprawnionych
						uczestników zgodnie z rolą i przypisaniem w systemie.
					</div>
				)}

				{formData.recipientsType === "session_present" && (
					<div className={styles.sessionBox}>
						<div className={styles.sessionToolbar}>
							<div className={styles.sessionSelectWrap}>
								<label htmlFor="cv-session-select" className={styles.label}>
									Posiedzenie (źródło frekwencji)
								</label>
								<select
									id="cv-session-select"
									className={styles.select}
									value={formData.selectedSessionId}
									onChange={(e) => handleSessionChange(e.target.value)}
									disabled={sessions.length === 0 || loadingPresent}
								>
									{sessions.length === 0 ? (
										<option value="">Brak posiedzeń</option>
									) : (
										sessions.map((s) => (
											<option key={s.id} value={String(s.id)}>
												{s.title || s.name || `Posiedzenie #${s.id}`}
												{s.date ? ` (${String(s.date).slice(0, 10)})` : ""}
											</option>
										))
									)}
								</select>
							</div>

							<button
								type="button"
								className={`${styles.btn} ${styles.btnSecondary}`}
								onClick={() => loadPresentForSession(formData.selectedSessionId)}
								disabled={!formData.selectedSessionId || loadingPresent}
							>
								<RefreshCw size={14} />
								{loadingPresent ? "Pobieranie…" : "Pobierz z frekwencji"}
							</button>
						</div>

						{presentError && (
							<div className={styles.warnNote}>{presentError}</div>
						)}

						{loadingPresent ? (
							<p className={styles.muted}>
								Pobieranie obecnych z listy frekwencji…
							</p>
						) : presentCandidates.length === 0 ? (
							<p className={styles.muted}>
								Brak osób oznaczonych jako obecne lub spóźnione dla wybranego
								posiedzenia.
							</p>
						) : (
							<>
								<div className={styles.infoBox}>
									Wczytano z bazy: <strong>{presentCandidates.length}</strong> ·
									Uprawnionych do głosowania:{" "}
									<strong>{formData.selectedMembers.length}</strong>
									{excludedCount > 0 ? ` · Wykluczonych: ${excludedCount}` : ""}
								</div>

								<p className={styles.hint}>
									Jeśli ktoś wyszedł z sali lub nie bierze udziału w głosowaniu,
									możesz go jednym kliknięciem wykluczyć z listy (lub
									przywrócić).
								</p>

								<div className={styles.presentList}>
									{presentCandidates.map((person) => {
										const included = selectedSet.has(person.id);
										return (
											<div
												key={person.id}
												className={`${styles.presentRow} ${included ? "" : styles.presentRowExcluded
													}`}
											>
												<div className={styles.presentInfo}>
													<span className={styles.presentName}>
														{person.name}
													</span>
													{person.club && (
														<span className={styles.presentClub}>
															· {person.club}
														</span>
													)}
													<span
														className={`${styles.presentStatusTag} ${person.status === "late"
															? styles.presentStatusTagLate
															: ""
															}`}
													>
														{person.status === "late" ? "Spóźniony" : "Obecny"}
													</span>
												</div>

												<button
													type="button"
													className={`${styles.btn} ${included ? styles.btnSecondary : styles.btnGhost
														}`}
													onClick={() =>
														handleTogglePresentCandidate(person.id)
													}
												>
													{included ? (
														<>
															<UserMinus size={14} />
															Wyklucz
														</>
													) : (
														<>
															<UserPlus size={14} />
															Przywróć
														</>
													)}
												</button>
											</div>
										);
									})}
								</div>
							</>
						)}
					</div>
				)}

				{formData.recipientsType === "groups" && (
					<div className={styles.field}>
						<label htmlFor="cv-group-search" className={styles.label}>
							Filtruj grupy i komisje
						</label>
						<input
							id="cv-group-search"
							type="text"
							className={styles.input}
							value={groupSearch}
							onChange={(e) => setGroupSearch(e.target.value)}
							placeholder="Wpisz nazwę grupy lub komisji…"
						/>

						<div className={styles.listBox}>
							{filteredGroups.length === 0 ? (
								<p className={styles.muted}>Brak grup spełniających kryteria.</p>
							) : (
								filteredGroups.map((group) => {
									const checked = formData.selectedGroups.includes(group.id);
									const count =
										group.memberCount ??
										members.filter((m) => m.group === group.name).length;
									return (
										<label
											key={group.id}
											className={`${styles.checkRow} ${checked ? styles.checkRowChecked : ""}`}
										>
											<input
												type="checkbox"
												checked={checked}
												onChange={() => handleGroupToggle(group.id)}
											/>
											<span className={styles.checkMain}>{group.name}</span>
											<span className={styles.badgeNeutral}>{count} osób</span>
										</label>
									);
								})
							)}
						</div>
					</div>
				)}

				{formData.recipientsType === "individual" && (
					<div className={styles.field}>
						<label htmlFor="cv-emails-input" className={styles.label}>
							Dodaj osoby po adresie e-mail
						</label>
						<p className={styles.hint}>
							Możesz wkleić kilka adresów naraz (oddzielonych spacją,
							przecinkiem, średnikiem lub nową linią).
						</p>

						<div className={styles.emailRow}>
							<textarea
								id="cv-emails-input"
								className={styles.textarea}
								value={memberEmailsInput}
								onChange={(e) => setMemberEmailsInput(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
										e.preventDefault();
										handleAddMembersFromEmails();
									}
								}}
								placeholder="np. jan.kowalski@domena.pl, anna.nowak@domena.pl"
							/>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={handleAddMembersFromEmails}
								disabled={!memberEmailsInput.trim()}
							>
								<Plus size={15} />
								Dopasuj
							</button>
						</div>

						{addedFeedback && <div className={styles.okNote}>{addedFeedback}</div>}

						{unmatchedEmails.length > 0 && (
							<div className={styles.warnNote}>
								<strong>Nie znaleziono konta dla:</strong>{" "}
								{unmatchedEmails.join(", ")}
							</div>
						)}

						<div className={styles.chips}>
							{formData.selectedMembers.length === 0 ? (
								<span className={styles.muted}>
									Nie wybrano jeszcze żadnych osób.
								</span>
							) : (
								formData.selectedMembers.map((id) => (
									<span key={id} className={styles.chip}>
										{getUserLabel(id)}
										<button
											type="button"
											aria-label="Usuń osobę"
											onClick={() => handleRemoveMember(id)}
										>
											<X size={13} />
										</button>
									</span>
								))
							)}
						</div>
					</div>
				)}
			</div>
		);
	};

	const renderStep3 = () => (
		<div className={styles.card}>
			<div className={styles.cardHead}>
				<h2>Czas i harmonogram głosowania</h2>
				<p>
					Ustal moment otwarcia głosowania oraz datę zakończenia lub długość
					trwania.
				</p>
			</div>

			<div className={styles.field}>
				<label htmlFor="cv-start" className={styles.label}>
					Data i godzina rozpoczęcia (opcjonalnie)
				</label>
				<input
					id="cv-start"
					type="datetime-local"
					className={`${styles.input} ${errors.startDateTime ? styles.hasError : ""}`}
					value={formData.startDateTime}
					onChange={(e) => {
						setFormData((prev) => ({
							...prev,
							startDateTime: e.target.value,
						}));
						setErrors((prev) => ({ ...prev, startDateTime: undefined }));
					}}
				/>
				{errors.startDateTime && (
					<span className={styles.error}>{errors.startDateTime}</span>
				)}
			</div>

			<div className={styles.field}>
				<span className={styles.label}>Sposób określenia końca głosowania</span>
				<div className={styles.segmented}>
					<button
						type="button"
						className={`${styles.segBtn} ${formData.durationType === "datetime" ? styles.segBtnActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, durationType: "datetime" }))
						}
					>
						Konkretna data i godzina
					</button>
					<button
						type="button"
						className={`${styles.segBtn} ${formData.durationType === "duration" ? styles.segBtnActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, durationType: "duration" }))
						}
					>
						Określony czas trwania
					</button>
				</div>
			</div>

			{formData.durationType === "datetime" ? (
				<div className={styles.field}>
					<label htmlFor="cv-end" className={styles.label}>
						Data i godzina zakończenia (opcjonalnie)
					</label>
					<input
						id="cv-end"
						type="datetime-local"
						className={`${styles.input} ${errors.endDateTime ? styles.hasError : ""}`}
						value={formData.endDateTime}
						onChange={(e) => {
							setFormData((prev) => ({
								...prev,
								endDateTime: e.target.value,
							}));
							setErrors((prev) => ({ ...prev, endDateTime: undefined }));
						}}
					/>
					{errors.endDateTime && (
						<span className={styles.error}>{errors.endDateTime}</span>
					)}
				</div>
			) : (
				<div className={styles.field}>
					<span className={styles.label}>Czas trwania od rozpoczęcia</span>
					<div className={styles.durationGrid}>
						<div className={styles.miniField}>
							<label htmlFor="cv-days">Dni</label>
							<input
								id="cv-days"
								type="number"
								min="0"
								className={styles.input}
								value={formData.durationDays}
								onChange={(e) =>
									setFormData((prev) => ({
										...prev,
										durationDays: Math.max(0, parseInt(e.target.value, 10) || 0),
									}))
								}
							/>
						</div>
						<div className={styles.miniField}>
							<label htmlFor="cv-hours">Godziny</label>
							<input
								id="cv-hours"
								type="number"
								min="0"
								max="23"
								className={styles.input}
								value={formData.durationHours}
								onChange={(e) =>
									setFormData((prev) => ({
										...prev,
										durationHours: Math.min(
											23,
											Math.max(0, parseInt(e.target.value, 10) || 0),
										),
									}))
								}
							/>
						</div>
						<div className={styles.miniField}>
							<label htmlFor="cv-minutes">Minuty</label>
							<input
								id="cv-minutes"
								type="number"
								min="0"
								max="59"
								className={styles.input}
								value={formData.durationMinutes}
								onChange={(e) =>
									setFormData((prev) => ({
										...prev,
										durationMinutes: Math.min(
											59,
											Math.max(0, parseInt(e.target.value, 10) || 0),
										),
									}))
								}
							/>
						</div>
					</div>
					{errors.duration && (
						<span className={styles.error}>{errors.duration}</span>
					)}
				</div>
			)}

			{computedEndDate && (
				<div className={styles.infoBox}>
					Przewidywane zakończenie głosowania:{" "}
					<strong>{computedEndDate.toLocaleString("pl-PL")}</strong>
				</div>
			)}
		</div>
	);

	const renderLinkPicker = ({
		linkedType,
		onChangeType,
		resId,
		onPickRes,
		amdId,
		onPickAmd,
		errorText,
		compact = false,
	}) => {
		const pendingAmendments = getPendingAmendmentsForResolution(resId);

		return (
			<div className={compact ? styles.subbox : styles.field}>
				<span className={styles.label}>Powiązanie z dokumentem</span>
				<div className={styles.segmented}>
					<button
						type="button"
						className={`${styles.segBtn} ${linkedType === "none" ? styles.segBtnActive : ""}`}
						onClick={() => onChangeType("none")}
					>
						Brak
					</button>
					<button
						type="button"
						className={`${styles.segBtn} ${linkedType === "resolution" ? styles.segBtnActive : ""}`}
						onClick={() => onChangeType("resolution")}
					>
						Uchwała
					</button>
					<button
						type="button"
						className={`${styles.segBtn} ${linkedType === "amendment" ? styles.segBtnActive : ""}`}
						onClick={() => onChangeType("amendment")}
					>
						Poprawka do uchwały
					</button>
				</div>

				{(linkedType === "resolution" || linkedType === "amendment") && (
					<div className={styles.pickerStack}>
						<input
							type="text"
							className={styles.input}
							value={resolutionSearch}
							onChange={(e) => setResolutionSearch(e.target.value)}
							placeholder="Szukaj uchwały po tytule…"
						/>

						<div className={styles.pickerList}>
							{groupedResolutionsBySession.length === 0 ? (
								<p className={styles.muted}>Brak pasujących uchwał.</p>
							) : (
								groupedResolutionsBySession.map((grp) => (
									<div key={grp.sessionKey} style={{ marginBottom: "10px" }}>
										<div
											style={{
												fontSize: "0.78rem",
												fontWeight: 700,
												color: "#4d473e",
												padding: "4px 8px",
												backgroundColor: "#f3f1ec",
												borderRadius: "6px",
												marginBottom: "4px",
											}}
										>
											{grp.sessionTitle}
										</div>
										{grp.items.map((res) => {
											const isPicked = String(res.id) === String(resId);
											const badge = getStatusBadgeStyle(res.status);
											return (
												<button
													key={res.id}
													type="button"
													className={`${styles.pickerItem} ${isPicked ? styles.pickerItemSelected : ""}`}
													onClick={() => onPickRes(res.id)}
												>
													<span className={styles.pickerTitle}>
														{res.title}
													</span>
													<span
														style={{
															display: "inline-flex",
															alignItems: "center",
															gap: "6px",
														}}
													>
														<span className={styles.badgeNeutral}>
															Oczekujące: {res.pendingCount}
														</span>
														<span
															className={styles.statusPill}
															style={{
																backgroundColor: badge.bg,
																color: badge.color,
																borderColor: badge.border,
															}}
														>
															{getStatusLabel(res.status)}
														</span>
													</span>
												</button>
											);
										})}
									</div>
								))
							)}
						</div>

						{linkedType === "amendment" && resId && (
							<div className={styles.field}>
								<span className={styles.label}>
									Poprawka oczekująca dla wybranej uchwały
								</span>
								{pendingAmendments.length === 0 ? (
									<p className={styles.muted}>
										Brak oczekujących poprawek dla tej uchwały.
									</p>
								) : (
									<div className={styles.pickerList}>
										{pendingAmendments.map((amd, idx) => {
											const isAlreadyVoted = hasAmendmentVoting(amd);
											const active =
												!isAlreadyVoted && String(amd.id) === String(amdId);
											return (
												<button
													key={amd.id}
													type="button"
													disabled={isAlreadyVoted}
													className={`${styles.pickerItem} ${active ? styles.pickerItemSelected : ""}`}
													style={
														isAlreadyVoted
															? {
																opacity: 0.55,
																backgroundColor: "#f3f1ec",
																borderColor: "#dcd6ca",
																cursor: "not-allowed",
															}
															: undefined
													}
													onClick={() => {
														if (isAlreadyVoted) return;
														onPickAmd(amd.id);
													}}
												>
													<span className={styles.pickerTitle}>
														Poprawka #{amd.id} ({idx + 1}) —{" "}
														{amd.author || "Autor nieznany"}
													</span>
													<span
														style={{
															display: "inline-flex",
															alignItems: "center",
															gap: "6px",
														}}
													>
														{isAlreadyVoted && (
															<span
																style={{
																	padding: "2px 8px",
																	fontSize: "0.75rem",
																	fontWeight: 600,
																	borderRadius: "999px",
																	backgroundColor: "#e5e1d8",
																	color: "#4d473e",
																	border: "1px solid #cfc9bc",
																}}
															>
																Ma już głosowanie
															</span>
														)}
														<span className={styles.badgeNeutral}>
															{getStatusLabel(amd.status || "pending")}
														</span>
													</span>
												</button>
											);
										})}
									</div>
								)}
							</div>
						)}
					</div>
				)}

				{errorText && <span className={styles.error}>{errorText}</span>}
			</div>
		);
	};

	const renderStep4 = () => (
		<div className={styles.card}>
			<div className={styles.cardHead}>
				<h2>Treść głosowania, tajność i załączniki</h2>
				<p>
					Skonfiguruj pytania lub powiązanie z dokumentem, tryb tajności oraz
					opcjonalne załączniki.
				</p>
			</div>

			{formData.votingMode === "single" ? (
				<>
					<div className={styles.field}>
						<label htmlFor="cv-single-question" className={styles.label}>
							Pytanie do zagłosowania *
						</label>
						<input
							id="cv-single-question"
							type="text"
							className={`${styles.input} ${errors.question ? styles.hasError : ""}`}
							value={formData.question}
							onChange={(e) => {
								setFormData((prev) => ({ ...prev, question: e.target.value }));
								setErrors((prev) => ({ ...prev, question: undefined }));
							}}
							placeholder="Np. Czy przyjmujesz poprawkę nr 3 bez zmian?"
						/>
						{errors.question && (
							<span className={styles.error}>{errors.question}</span>
						)}
					</div>

					{renderLinkPicker({
						linkedType: formData.linkedItemType,
						onChangeType: handleLinkedItemTypeChange,
						resId: selectedResolution,
						onPickRes: handleSingleResolutionPick,
						amdId: selectedAmendment,
						onPickAmd: handleSingleAmendmentPick,
						errorText: errors.linkedItem,
					})}
				</>
			) : (
				<div className={styles.field}>
					<span className={styles.label}>Pytania w głosowaniu zbiorczym *</span>

					<div className={styles.questionBuilder}>
						<div className={styles.builderTop}>
							<strong>
								{editingQuestionId
									? "Edycja wybranego pytania"
									: "Nowe pytanie do listy"}
							</strong>
							{editingQuestionId && (
								<button
									type="button"
									className={styles.linkBtn}
									onClick={resetQuestionDraft}
								>
									Anuluj edycję
								</button>
							)}
						</div>

						<input
							type="text"
							className={`${styles.input} ${questionErrors.text ? styles.hasError : ""}`}
							value={questionDraft.text}
							onChange={(e) => {
								setQuestionDraft((prev) => ({ ...prev, text: e.target.value }));
								setQuestionErrors((prev) => ({ ...prev, text: undefined }));
							}}
							placeholder="Treść pytania głosowanego…"
						/>
						{questionErrors.text && (
							<span className={styles.error}>{questionErrors.text}</span>
						)}

						{renderLinkPicker({
							linkedType: questionDraft.linkedItemType,
							onChangeType: (t) =>
								setQuestionDraft((prev) => ({
									...prev,
									linkedItemType: t,
									linkedItemId: "",
									resolutionId: "",
								})),
							resId: questionDraft.resolutionId,
							onPickRes: (rId) =>
								setQuestionDraft((prev) => ({
									...prev,
									resolutionId: String(rId),
									linkedItemId:
										prev.linkedItemType === "resolution" ? String(rId) : "",
								})),
							amdId: questionDraft.linkedItemId,
							onPickAmd: (aId) =>
								setQuestionDraft((prev) => ({
									...prev,
									linkedItemId: String(aId),
								})),
							errorText: questionErrors.linkedItem,
							compact: true,
						})}

						<div className={styles.builderActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={handleSaveQuestion}
							>
								<Check size={15} />
								{editingQuestionId ? "Zapisz zmianę pytania" : "Dodaj pytanie"}
							</button>
						</div>
					</div>

					{errors.questions && (
						<span className={styles.error}>{errors.questions}</span>
					)}

					<div className={styles.questionsList}>
						{formData.questions.length === 0 ? (
							<p className={styles.muted}>
								Lista pytań jest pusta. Dodaj przynajmniej jedno pytanie powyżej.
							</p>
						) : (
							formData.questions.map((q, idx) => (
								<div key={q.id} className={styles.questionCard}>
									<div className={styles.questionMain}>
										<span className={styles.qIndex}>#{idx + 1}</span>
										<div>
											<div className={styles.qText}>{q.text}</div>
											{q.linkedItemType !== "none" && (
												<div className={styles.qMeta}>
													Powiązanie:{" "}
													{q.linkedItemType === "resolution"
														? `Uchwała #${q.linkedItemId}`
														: `Poprawka #${q.linkedItemId}`}
												</div>
											)}
										</div>
									</div>

									<div className={styles.qActions}>
										<button
											type="button"
											className={styles.iconBtn}
											title="Wyżej"
											disabled={idx === 0}
											onClick={() => handleMoveQuestion(q.id, "up")}
										>
											<ChevronUp size={15} />
										</button>
										<button
											type="button"
											className={styles.iconBtn}
											title="Niżej"
											disabled={idx === formData.questions.length - 1}
											onClick={() => handleMoveQuestion(q.id, "down")}
										>
											<ChevronDown size={15} />
										</button>
										<button
											type="button"
											className={styles.iconBtn}
											title="Edytuj"
											onClick={() => handleStartEditQuestion(q)}
										>
											<Pencil size={14} />
										</button>
										<button
											type="button"
											className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
											title="Usuń"
											onClick={() => handleDeleteQuestion(q.id)}
										>
											<Trash2 size={14} />
										</button>
									</div>
								</div>
							))
						)}
					</div>
				</div>
			)}

			<div className={styles.field}>
				<span className={styles.label}>Jawność głosowania</span>
				<div className={styles.choiceGrid}>
					<button
						type="button"
						className={`${styles.choiceCard} ${!formData.isAnonymous ? styles.choiceCardActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, isAnonymous: false }))
						}
					>
						<span className={styles.choiceTitle}>
							<Eye size={15} /> Głosowanie jawne
						</span>
						<span className={styles.choiceDesc}>
							Oddane głosy są przypisane do głosujących osób.
						</span>
					</button>

					<button
						type="button"
						className={`${styles.choiceCard} ${formData.isAnonymous ? styles.choiceCardActive : ""}`}
						onClick={() =>
							setFormData((prev) => ({ ...prev, isAnonymous: true }))
						}
					>
						<span className={styles.choiceTitle}>
							<EyeOff size={15} /> Głosowanie tajne
						</span>
						<span className={styles.choiceDesc}>
							Tożsamość głosującego nie jest powiązana z oddanym głosem.
						</span>
					</button>
				</div>
			</div>

			<div className={styles.field}>
				<span className={styles.label}>Osoby zarządzające (opcjonalnie)</span>
				<input
					type="text"
					className={styles.input}
					value={managerSearch}
					onChange={(e) => setManagerSearch(e.target.value)}
					placeholder="Szukaj po imieniu, nazwisku lub roli…"
				/>
				<div className={`${styles.listBox} ${styles.listCompact}`}>
					{filteredManagers.map((u) => {
						const checked = formData.managers.includes(u.id);
						return (
							<label
								key={u.id}
								className={`${styles.checkRow} ${checked ? styles.checkRowChecked : ""}`}
							>
								<input
									type="checkbox"
									checked={checked}
									onChange={() => handleManagerToggle(u.id)}
								/>
								<span className={styles.checkMain}>
									{u.name || u.username}
								</span>
								<span className={styles.badgeNeutral}>
									{u.role || "użytkownik"}
								</span>
							</label>
						);
					})}
				</div>
			</div>

			<div className={styles.field}>
				<span className={styles.label}>Załączniki (opcjonalnie)</span>
				<div className={styles.attachBar}>
					<input
						ref={fileInputRef}
						type="file"
						multiple
						style={{ display: "none" }}
						onChange={handleFilesChange}
					/>
					<button
						type="button"
						className={`${styles.btn} ${styles.btnSecondary}`}
						onClick={() => fileInputRef.current?.click()}
					>
						<Plus size={15} />
						Dodaj pliki
					</button>
				</div>

				{formData.attachments.length > 0 && (
					<ul className={styles.fileList}>
						{formData.attachments.map((file, i) => (
							<li key={`${file.name || "file"}-${i}`}>
								<span>{typeof file === "string" ? file : file.name}</span>
								<button
									type="button"
									className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
									onClick={() => handleRemoveAttachment(i)}
								>
									<X size={14} />
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);

	const renderStep5 = () => {
		const linkedRes = resolutions.find(
			(r) => String(r.id) === String(selectedResolution || formData.linkedItemId),
		);

		return (
			<div className={styles.card}>
				<div className={styles.cardHead}>
					<h2>
						{isEditMode
							? "Podsumowanie przed zapisaniem zmian"
							: "Podsumowanie przed utworzeniem"}
					</h2>
					<p>
						Sprawdź wszystkie ustawienia. Możesz w każdej chwili wrócić do
						wybranego kroku i poprawić dane.
					</p>
				</div>

				<dl className={styles.summaryGrid}>
					<div>
						<dt>Tytuł</dt>
						<dd>{formData.title || "—"}</dd>
					</div>
					<div>
						<dt>Tryb i kategoria</dt>
						<dd>
							{formData.votingMode === "batch" ? "Zbiorcze" : "Pojedyncze"} ·{" "}
							{CATEGORY_LABELS[formData.category] || "—"}
						</dd>
					</div>
					<div>
						<dt>Odbiorcy</dt>
						<dd>{getRecipientsPreviewLabel()}</dd>
					</div>
					<div>
						<dt>Rozpoczęcie</dt>
						<dd>
							{formData.startDateTime
								? new Date(formData.startDateTime).toLocaleString("pl-PL")
								: "—"}
						</dd>
					</div>
					<div>
						<dt>Zakończenie</dt>
						<dd>
							{computedEndDate
								? computedEndDate.toLocaleString("pl-PL")
								: "—"}
						</dd>
					</div>
					<div>
						<dt>Tajność</dt>
						<dd>{formData.isAnonymous ? "Głosowanie tajne" : "Głosowanie jawne"}</dd>
					</div>
				</dl>

				{formData.description && (
					<div className={styles.summaryBlock}>
						<strong>Opis</strong>
						<p>{formData.description}</p>
					</div>
				)}

				{formData.votingMode === "single" ? (
					<div className={styles.summaryBlock}>
						<strong>Powiązanie</strong>
						<p>
							{formData.linkedItemType === "none" && "Brak powiązania"}
							{formData.linkedItemType === "resolution" &&
								`Uchwała: ${linkedRes?.title || `#${formData.linkedItemId}`}`}
							{formData.linkedItemType === "amendment" &&
								`Poprawka #${formData.linkedItemId} (uchwała: ${linkedRes?.title || `#${selectedResolution}`})`}
						</p>
					</div>
				) : (
					<div className={styles.summaryBlock}>
						<strong>Pytania ({formData.questions.length})</strong>
						<ol className={styles.summaryOl}>
							{formData.questions.map((q) => (
								<li key={q.id}>{q.text}</li>
							))}
						</ol>
					</div>
				)}
			</div>
		);
	};

	if (loading) {
		return (
			<div className={styles.page}>
				<div className={styles.loading}>
					{isEditMode
						? "Ładowanie danych głosowania do edycji…"
						: "Ładowanie formularza głosowania…"}
				</div>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>Głosowania</p>
					<h1 className={styles.title}>
						{isEditMode ? `Edycja głosowania #${votingId}` : "Nowe głosowanie"}
					</h1>
					<p className={styles.subtitle}>
						{isEditMode
							? "Zaktualizuj ustawienia głosowania w 5 przejrzystych krokach."
							: "Utwórz głosowanie pojedyncze lub zbiorcze w 5 przejrzystych krokach."}
					</p>
				</div>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnGhost}`}
					onClick={() => navigate("/glosowania")}
				>
					<ArrowLeft size={15} />
					Wróć do listy
				</button>
			</header>

			{loadError && (
				<div className={`${styles.alert} ${styles.alertWarn}`}>{loadError}</div>
			)}
			{submitError && (
				<div className={`${styles.alert} ${styles.alertError}`}>
					{submitError}
				</div>
			)}

			<nav className={styles.stepper} aria-label="Kroki tworzenia głosowania">
				{STEPS.map((step) => {
					const isDone = step.id < currentStep;
					const isCurrent = step.id === currentStep;
					return (
						<button
							key={step.id}
							type="button"
							className={`${styles.step} ${isCurrent ? styles.stepCurrent : ""} ${isDone ? styles.stepDone : ""}`}
							onClick={() => goToStep(step.id)}
						>
							<span className={styles.stepNum}>
								{isDone ? <Check size={13} /> : step.id}
							</span>
							<span>{step.title}</span>
						</button>
					);
				})}
			</nav>

			<div className={styles.layout}>
				<form className={styles.main} onSubmit={handleSubmit} noValidate>
					{currentStep === 1 && renderStep1()}
					{currentStep === 2 && renderStep2()}
					{currentStep === 3 && renderStep3()}
					{currentStep === 4 && renderStep4()}
					{currentStep === 5 && renderStep5()}

					<div className={styles.footerNav}>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnSecondary}`}
							onClick={handlePrevStep}
							disabled={currentStep === 1 || isSubmitting}
						>
							<ArrowLeft size={15} />
							Poprzedni krok
						</button>

						{currentStep < 5 ? (
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={handleNextStep}
								disabled={isSubmitting}
							>
								Następny krok
								<ArrowRight size={15} />
							</button>
						) : (
							<button
								type="submit"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={isSubmitting}
							>
								<Check size={15} />
								{isSubmitting
									? isEditMode
										? "Zapisywanie…"
										: "Tworzenie…"
									: isEditMode
										? "Zapisz zmiany"
										: "Utwórz głosowanie"}
							</button>
						)}
					</div>
				</form>

				<aside className={styles.previewCard} aria-label="Podgląd głosowania">
					<div className={styles.previewHead}>
						<Vote size={15} />
						<span>Podgląd</span>
					</div>

					<div className={styles.previewTitle}>
						{formData.title.trim() || "Brak tytułu"}
					</div>

					<div className={styles.previewRow}>
						<FileText size={14} />
						<span>
							{formData.votingMode === "batch"
								? `Zbiorcze (${formData.questions.length} pytań)`
								: "Pojedyncze"}{" "}
							· {CATEGORY_LABELS[formData.category] || "bez kategorii"}
						</span>
					</div>

					<div className={styles.previewRow}>
						<Users size={14} />
						<span>{getRecipientsPreviewLabel()}</span>
					</div>

					<div className={styles.previewRow}>
						<Clock size={14} />
						<span>
							{formData.startDateTime
								? new Date(formData.startDateTime).toLocaleString("pl-PL")
								: "Termin nieustalony"}
						</span>
					</div>

					<div className={styles.previewTag}>
						{formData.isAnonymous ? "Tajne" : "Jawne"}
					</div>
				</aside>
			</div>
		</div>
	);
}