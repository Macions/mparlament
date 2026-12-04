import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import styles from "./SessionDetails.module.css";
import { useSocket } from "../../../socket/SocketProvider";
import {
	Check,
	ArrowUp,
	ArrowDown,
	X,
	Pencil,
	Trash2,
	ChevronLeft,
	ChevronRight,
	Minus,
	Search,
	UserX,
	UserCheck,
	Clock,
	LocateFixed,
	Mic,
} from "lucide-react";

const PAGE_SIZE = 15;

const SPEECH_FORMS = [
	"Mówi",
	"Sprawozdaje",
	"Zadaje pytanie",
	"Odpowiada",
	"Przedstawia wniosek",
	"Zabiera głos",
];

const getCurrentTime = () => {
	const now = new Date();
	return now.toLocaleTimeString("pl-PL", {
		hour: "2-digit",
		minute: "2-digit",
	});
};

const parseTimeToMinutes = (timeStr) => {
	if (
		!timeStr ||
		typeof timeStr !== "string" ||
		timeStr.includes("Przerwa") ||
		timeStr.includes("Nowy")
	) {
		return Infinity;
	}
	const parts = timeStr.split(":");
	if (parts.length !== 2) return Infinity;
	const hours = parseInt(parts[0], 10);
	const minutes = parseInt(parts[1], 10);
	if (isNaN(hours) || isNaN(minutes)) return Infinity;
	return hours * 60 + minutes;
};

function pluralize(n, one, few, many) {
	if (n === 1) return one;
	const mod10 = n % 10;
	const mod100 = n % 100;
	if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
	return many;
}

const parseJsonArray = (raw, nestedKeys = ["schedule", "speakers", "items", "data"]) => {
	let current = raw;
	for (let i = 0; i < 3; i += 1) {
		if (Array.isArray(current)) return current;
		if (typeof current === "string") {
			const trimmed = current.trim();
			if (!trimmed) return [];
			try {
				current = JSON.parse(trimmed);
			} catch {
				return [];
			}
		} else if (current && typeof current === "object") {
			const foundKey = nestedKeys.find((k) => Array.isArray(current[k]));
			if (foundKey) return current[foundKey];
			return [];
		} else {
			return [];
		}
	}
	return Array.isArray(current) ? current : [];
};

const dedupeSpeakers = (list = []) => {
	const parsed = parseJsonArray(list, ["speakers", "items", "data"]);
	const map = new Map();

	for (const item of parsed) {
		const key = String(item?.name || "")
			.trim()
			.toLowerCase();
		if (!key) continue;

		const existing = map.get(key);
		if (!existing) {
			map.set(key, item);
			continue;
		}

		const existingHasClub = Boolean(String(existing.club || "").trim());
		const currentHasClub = Boolean(String(item.club || "").trim());
		const existingIsGenericRole =
			String(existing.role || "").trim() === "Parlamentarzysta";
		const currentIsGenericRole =
			String(item.role || "").trim() === "Parlamentarzysta";

		if (
			(!existingHasClub && currentHasClub) ||
			(existingIsGenericRole && !currentIsGenericRole)
		) {
			map.set(key, {
				...item,
				status: existing.status || item.status,
				time: existing.time || item.time,
				speechForm: existing.speechForm || item.speechForm,
			});
		}
	}

	return Array.from(map.values());
};

const formatElapsedDuration = (seconds) => {
	const safe = Math.max(0, Number(seconds) || 0);
	const mins = Math.floor(safe / 60);
	const secs = safe % 60;
	return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

const SPEAKER_STATUS_META = {
	active: { label: "Mówi", tone: "warn", itemMod: "active" },
	done: { label: "Wystąpił", tone: "ok", itemMod: "finished" },
	waiting: { label: "Oczekuje", tone: "neutral", itemMod: "upcoming" },
};

const SCHEDULE_STATUS_META = {
	active: { label: "Aktywny", tone: "warn", itemMod: "active" },
	done: { label: "Zrealizowany", tone: "ok", itemMod: "finished" },
	waiting: { label: "Oczekuje", tone: "neutral", itemMod: "upcoming" },
	crossed: { label: "Wykreślony", tone: "bad", itemMod: "archived" },
	disabled: { label: "Wyłączony", tone: "neutral", itemMod: "archived" },
};

function StatusPill({ label, tone = "neutral" }) {
	return (
		<span className={`${styles.pill} ${styles[`pill--${tone}`]}`}>{label}</span>
	);
}

export default function SessionDetails() {
	const { socket, isConnected } = useSocket();
	const [session, setSession] = useState(null);
	const [displayPoint, setDisplayPoint] = useState(null);
	const [schedule, setSchedule] = useState([]);
	const [title, setTitle] = useState("");
	const [date, setDate] = useState("");

	const [plannedSpeakers, setPlannedSpeakers] = useState([]);
	const [currentSpeakerIndex, setCurrentSpeakerIndex] = useState(-1);
	const [speakers, setSpeakers] = useState([]);
	const [parliamentarians, setParliamentarians] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [displaySpeaker, setDisplaySpeaker] = useState(null);

	// Wyłączenie mówcy z zachowaniem punktu + możliwość przywrócenia
	const [speakerBackup, setSpeakerBackup] = useState(null);
	const [isSpeakerDisabled, setIsSpeakerDisabled] = useState(false);

	// Wybrana forma wystąpienia (np. "Mówi", "Sprawozdaje" itd.)
	const [speechForm, setSpeechForm] = useState("Mówi");
	const [customSpeechForm, setCustomSpeechForm] = useState("");
	const [speechStartedAt, setSpeechStartedAt] = useState(null);
	const [elapsedSeconds, setElapsedSeconds] = useState(0);

	// Główna zakładka widoku: "overview" | "speakers" | "schedule"
	const [sectionTab, setSectionTab] = useState("overview");
	const [speakerStatusFilter, setSpeakerStatusFilter] = useState("all");
	const [speakerClubFilter, setSpeakerClubFilter] = useState("all");
	const [speakerSearch, setSpeakerSearch] = useState("");
	const [scheduleFilter, setScheduleFilter] = useState("all");
	const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

	// Szybkie dodawanie punktu harmonogramu
	const [newPointTime, setNewPointTime] = useState("");
	const [newPointTitle, setNewPointTitle] = useState("");

	const [sessionMode, setSessionMode] = useState("normal");
	const [scheduleBackup, setScheduleBackup] = useState(null);
	const [activeIndexBackup, setActiveIndexBackup] = useState(null);
	const [draftSpeakerName, setDraftSpeakerName] = useState("");
	const [showSuggestions, setShowSuggestions] = useState(false);
	const [newSpeakerName, setNewSpeakerName] = useState("");
	const [newSpeakerClub, setNewSpeakerClub] = useState("");
	const [newSpeakerRole, setNewSpeakerRole] = useState("Parlamentarzysta");
	const [breakEndTime, setBreakEndTime] = useState("");
	const [isAuthorized, setIsAuthorized] = useState(false);
	const [speakerChanging, setSpeakerChanging] = useState(false);
	const [pointChanging, setPointChanging] = useState(false);
	const [isPointDisabled, setIsPointDisabled] = useState(false);
	const [customSpeakers] = useState({});
	const [zoContent, setZoContent] = useState("Sprawdzanie obecności");
	const [isEditingZO, setIsEditingZO] = useState(false);
	const [adminMode, setAdminMode] = useState(false);

	const saveTimer = useRef(null);
	const isLocalUpdate = useRef(false);
	const resetLocalUpdateTimer = useRef(null);
	const blurTimer = useRef(null);
	const activeScheduleRowRef = useRef(null);

	const activeSpeechForm = useMemo(() => {
		if (speechForm === "__custom__") {
			return customSpeechForm.trim() || "Mówi";
		}
		return speechForm || "Mówi";
	}, [speechForm, customSpeechForm]);

	useEffect(() => {
		setVisibleLimit(PAGE_SIZE);
	}, [speakerSearch, speakerStatusFilter, speakerClubFilter, sectionTab]);

	// Stoper czasu wystąpienia aktywnego mówcy
	useEffect(() => {
		if (!displaySpeaker || sessionMode === "break" || isSpeakerDisabled) {
			setElapsedSeconds(0);
			return;
		}
		const baseTime = speechStartedAt || Date.now();
		if (!speechStartedAt) {
			setSpeechStartedAt(baseTime);
		}
		setElapsedSeconds(Math.floor((Date.now() - baseTime) / 1000));

		const interval = setInterval(() => {
			setElapsedSeconds(Math.floor((Date.now() - baseTime) / 1000));
		}, 1000);

		return () => clearInterval(interval);
	}, [displaySpeaker, sessionMode, isSpeakerDisabled, speechStartedAt]);

	const getAuthHeaders = useCallback((includeJson = false) => {
		const currentToken = localStorage.getItem("token");
		const headers = {};
		if (currentToken) headers.Authorization = `Bearer ${currentToken}`;
		if (includeJson) headers["Content-Type"] = "application/json";
		return headers;
	}, []);

	const applySessionData = useCallback((rawSessionData) => {
		const sessionData =
			rawSessionData?.session && typeof rawSessionData.session === "object"
				? rawSessionData.session
				: rawSessionData?.data &&
					typeof rawSessionData.data === "object" &&
					!Array.isArray(rawSessionData.data)
					? rawSessionData.data
					: rawSessionData || {};

		const rawSpeaker =
			sessionData.currentSpeaker ?? sessionData.current_speaker ?? null;
		const rawPoint =
			sessionData.currentPoint ?? sessionData.current_point ?? null;
		const rawSchedule =
			sessionData.schedule ??
			sessionData.session_schedule ??
			sessionData.points ??
			[];
		const rawZo = sessionData.zoContent ?? sessionData.zo_content;
		const rawMode = sessionData.sessionMode ?? sessionData.session_mode;
		const rawSpeakers = sessionData.speakers ?? sessionData.session_speakers;

		setDisplaySpeaker(rawSpeaker);
		if (rawSpeaker) {
			setSpeakerBackup(rawSpeaker);
			setIsSpeakerDisabled(false);
			setSpeechStartedAt(Date.now());
			if (rawSpeaker.speechForm) {
				setSpeechForm(
					SPEECH_FORMS.includes(rawSpeaker.speechForm)
						? rawSpeaker.speechForm
						: "__custom__",
				);
				if (!SPEECH_FORMS.includes(rawSpeaker.speechForm)) {
					setCustomSpeechForm(rawSpeaker.speechForm);
				}
			}
		} else {
			setSpeechStartedAt(null);
		}

		setDisplayPoint(rawPoint);
		setSchedule(parseJsonArray(rawSchedule, ["schedule", "items", "data"]));
		setTitle(sessionData.title ?? "");
		setDate(sessionData.date ?? "");
		if (rawZo) setZoContent(rawZo);
		if (rawMode) setSessionMode(rawMode);

		const deduped = dedupeSpeakers(rawSpeakers);
		if (deduped.length > 0) {
			setPlannedSpeakers(deduped);
			if (rawSpeaker?.name) {
				const idx = deduped.findIndex(
					(s) =>
						String(s.name || "").trim().toLowerCase() ===
						String(rawSpeaker.name || "").trim().toLowerCase(),
				);
				setCurrentSpeakerIndex(idx);
			}
		}
	}, []);

	const updateSession = useCallback(
		async (updatedData) => {
			isLocalUpdate.current = true;
			if (resetLocalUpdateTimer.current) {
				clearTimeout(resetLocalUpdateTimer.current);
			}

			setSession((prev) => ({ ...(prev || {}), ...updatedData }));

			const sessionId = session?.id || session?._id;
			const endpoints = [
				sessionId ? `/api/sessions/${sessionId}` : null,
				"/api/sessions/current",
				"/api/session/current",
			].filter(Boolean);

			try {
				let lastStatus = null;
				for (const url of endpoints) {
					const response = await fetch(url, {
						method: "PUT",
						headers: getAuthHeaders(true),
						body: JSON.stringify(updatedData),
					});

					if (response.ok) {
						const data = await response.json();
						setSession((prev) => ({ ...(prev || {}), ...data }));
						setError("");
						return;
					}

					lastStatus = response.status;
					if (response.status !== 404) {
						throw new Error(`Błąd zapisu sesji (${response.status})`);
					}
				}

				if (lastStatus === 404 && socket && isConnected) {
					socket.emit("sessionUpdated", updatedData);
				}
			} catch (err) {
				setError(err.message);
			} finally {
				resetLocalUpdateTimer.current = setTimeout(() => {
					isLocalUpdate.current = false;
				}, 400);
			}
		},
		[getAuthHeaders, session, socket, isConnected],
	);

	const updateSessionDebounced = useCallback(
		(data) => {
			if (saveTimer.current) clearTimeout(saveTimer.current);
			saveTimer.current = setTimeout(() => {
				updateSession(data);
			}, 800);
		},
		[updateSession],
	);

	useEffect(() => {
		return () => {
			if (saveTimer.current) clearTimeout(saveTimer.current);
			if (resetLocalUpdateTimer.current) {
				clearTimeout(resetLocalUpdateTimer.current);
			}
			if (blurTimer.current) clearTimeout(blurTimer.current);
		};
	}, []);

	const syncDisplayPointWithSchedule = useCallback(

		(nextSchedule, currentPoint) => {
			if (isPointDisabled || sessionMode === "break" || sessionMode === "zo") return false;
			if (sessionMode !== "normal" || !currentPoint) return false;
			const activeIndex = nextSchedule.findIndex(
				(item) => item.status === "active",
			);
			if (activeIndex === -1) return false;
			const activeItem = nextSchedule[activeIndex];
			const newPoint = {
				number: String(activeIndex + 1),
				title: activeItem.title,
				type: currentPoint.type,
			};
			if (
				newPoint.number === currentPoint.number &&
				newPoint.title === currentPoint.title &&
				newPoint.type === currentPoint.type
			) {
				return false;
			}
			setPointChanging(true);
			setDisplayPoint(newPoint);
			setTimeout(() => setPointChanging(false), 400);
			return true;
		},
		[sessionMode, isPointDisabled],
	);
	useEffect(() => {
		if (!socket) return;
		const handleZOUpdate = (newZoContent) => {
			setZoContent(newZoContent);
			if (sessionMode === "zo") {
				setDisplayPoint((prev) =>
					prev ? { ...prev, type: newZoContent } : prev,
				);
			}
		};
		socket.on("zoContentUpdated", handleZOUpdate);
		return () => socket.off("zoContentUpdated", handleZOUpdate);
	}, [socket, sessionMode]);

	useEffect(() => {
		if (!socket) return;

		const handleScheduleUpdate = (newSchedule) => {
			if (isLocalUpdate.current) return;
			const parsedSchedule = parseJsonArray(newSchedule, [
				"schedule",
				"items",
				"data",
			]);
			setPointChanging(true);
			setTimeout(() => {
				setSchedule(parsedSchedule);
				const pointChanged = syncDisplayPointWithSchedule(
					parsedSchedule,
					displayPoint,
				);
				if (!pointChanged) setPointChanging(false);
			}, 200);
		};

		const handleSpeakerUpdate = (newSpeaker) => {
			if (isLocalUpdate.current) return;
			setSpeakerChanging(true);
			setTimeout(() => {
				setDisplaySpeaker(newSpeaker);
				if (newSpeaker) {
					setSpeakerBackup(newSpeaker);
					setIsSpeakerDisabled(false);
					setSpeechStartedAt(Date.now());
				}
				setSpeakerChanging(false);
			}, 200);
		};

		const handleSpeakersUpdate = (newSpeakers) => {
			if (isLocalUpdate.current) return;
			setPlannedSpeakers(dedupeSpeakers(newSpeakers));
		};

		const handleSessionModeUpdate = (newMode) => {
			if (isLocalUpdate.current) return;
			setSessionMode(newMode);
			if (newMode === "break") {
				setDisplaySpeaker(null);
				setSpeechStartedAt(null);
			}
		};

		socket.on("sessionModeUpdated", handleSessionModeUpdate);
		socket.on("scheduleUpdated", handleScheduleUpdate);
		socket.on("speakerUpdated", handleSpeakerUpdate);
		socket.on("speakersUpdated", handleSpeakersUpdate);

		return () => {
			socket.off("scheduleUpdated", handleScheduleUpdate);
			socket.off("speakerUpdated", handleSpeakerUpdate);
			socket.off("speakersUpdated", handleSpeakersUpdate);
			socket.off("sessionModeUpdated", handleSessionModeUpdate);
		};
	}, [socket, displayPoint, syncDisplayPointWithSchedule]);

	// Wyłączenie mówcy z zachowaniem punktu oraz przywrócenie
	const disableCurrentSpeaker = () => {
		if (!displaySpeaker && !speakerBackup) return;
		const currentToBackup = displaySpeaker || speakerBackup;
		setSpeakerBackup(currentToBackup);
		setIsSpeakerDisabled(true);
		setDisplaySpeaker(null);
		setSpeechStartedAt(null);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setNotice(
			`Wyłączono mówcę (${currentToBackup?.name || "mówca"}) — aktualny punkt obrad pozostaje bez zmian.`,
		);
		updateSession({ currentSpeaker: null });
	};

	const restoreCurrentSpeaker = () => {
		if (!speakerBackup) return;
		const restored = {
			...speakerBackup,
			speechForm: activeSpeechForm || speakerBackup.speechForm || "Mówi",
		};
		setDisplaySpeaker(restored);
		setIsSpeakerDisabled(false);
		setSpeechStartedAt(Date.now());
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setNotice(`Przywrócono mówcę: ${restored.name}.`);
		updateSession({ currentSpeaker: restored });
	};

	// Zmiana formy wystąpienia (np. "Mówi", "Sprawozdaje" itd.)
	const handleSpeechFormChange = (nextForm) => {
		setSpeechForm(nextForm);
		const formToApply =
			nextForm === "__custom__"
				? customSpeechForm.trim() || "Mówi"
				: nextForm || "Mówi";

		if (displaySpeaker) {
			const updatedSpeaker = { ...displaySpeaker, speechForm: formToApply };
			setDisplaySpeaker(updatedSpeaker);
			setSpeakerBackup(updatedSpeaker);
			updateSessionDebounced({ currentSpeaker: updatedSpeaker });
		}
	};

	const handleCustomSpeechFormChange = (value) => {
		setCustomSpeechForm(value);
		if (speechForm === "__custom__" && displaySpeaker) {
			const updatedSpeaker = {
				...displaySpeaker,
				speechForm: value.trim() || "Mówi",
			};
			setDisplaySpeaker(updatedSpeaker);
			setSpeakerBackup(updatedSpeaker);
			updateSessionDebounced({ currentSpeaker: updatedSpeaker });
		}
	};

	const toggleCrossItem = (index) => {
		const newSchedule = schedule.map((item, i) =>
			i === index
				? { ...item, status: item.status === "crossed" ? "waiting" : "crossed" }
				: item,
		);
		setSchedule(newSchedule);
		syncDisplayPointWithSchedule(newSchedule, displayPoint);
		updateSession({ schedule: newSchedule });
	};

	const disableCurrentPoint = () => {
		if (sessionMode === "break" || sessionMode === "zo") return;

		if (!scheduleBackup) {
			setScheduleBackup([...schedule]);
			setActiveIndexBackup(
				schedule.findIndex((item) => item.status === "active"),
			);
		}

		const newSchedule = schedule.map((item) =>
			item.status === "active" ? { ...item, status: "disabled" } : item,
		);
		setSchedule(newSchedule);
		setDisplayPoint(null);
		setIsPointDisabled(true);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Wyłączono wyświetlanie aktualnego punktu.");
		updateSession({ schedule: newSchedule, currentPoint: null });
	};

	const restoreCurrentPoint = () => {
		if (!scheduleBackup) return;

		const restoredSchedule = scheduleBackup.map((item, index) =>
			index === activeIndexBackup ? { ...item, status: "active" } : item,
		);
		const activeIdx = restoredSchedule.findIndex((item) => item.status === "active");
		const restoredPoint =
			activeIdx !== -1
				? {
					number: String(activeIdx + 1),
					title: restoredSchedule[activeIdx].title,
					type: displayPoint?.type || session?.currentPoint?.type || "",
				}
				: session?.currentPoint || null;

		setSchedule(restoredSchedule);
		setScheduleBackup(null);
		setActiveIndexBackup(null);
		setIsPointDisabled(false);
		setDisplayPoint(restoredPoint);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Przywrócono wyświetlanie aktualnego punktu.");
		updateSession({ schedule: restoredSchedule, currentPoint: restoredPoint });
	};

	const getSpeakerData = (name, speakerOverrides) => {
		if (speakerOverrides && speakerOverrides[name]) {
			return speakerOverrides[name];
		}
		const found = parliamentarians.find(
			(p) => `${p.firstName} ${p.lastName}`.trim() === name,
		);
		if (found) {
			return {
				club: found.clubName || "",
				role:
					Array.isArray(found.functions) && found.functions.length > 0
						? found.functions.join(", ")
						: "Parlamentarzysta",
			};
		}
		return { club: "", role: "Parlamentarzysta" };
	};

	const activateSpeakerAtIndex = useCallback(
		(targetIndex, previousIndex) => {
			const targetSpeaker = plannedSpeakers[targetIndex];
			if (!targetSpeaker) return;

			const updated = plannedSpeakers.map((s, i) => {
				if (previousIndex !== undefined && previousIndex !== -1 && i === previousIndex && s.status === "active") {
					return {
						...s,
						status: targetIndex > previousIndex ? "done" : "waiting",
					};
				}
				if (s.status === "active" && i !== targetIndex) {
					return { ...s, status: "done" };
				}
				if (i === targetIndex) {
					return {
						...s,
						status: "active",
						time: s.time || getCurrentTime(),
						speechForm: activeSpeechForm,
					};
				}
				return s;
			});

			const activeObj = {
				...targetSpeaker,
				status: "active",
				time: targetSpeaker.time || getCurrentTime(),
				speechForm: activeSpeechForm,
			};

			setPlannedSpeakers(updated);
			setCurrentSpeakerIndex(targetIndex);
			setDisplaySpeaker(activeObj);
			setSpeakerBackup(activeObj);
			setIsSpeakerDisabled(false);
			setSpeechStartedAt(Date.now());
			setSpeakerChanging(true);
			setTimeout(() => setSpeakerChanging(false), 400);
			setNotice(`${activeSpeechForm}: ${activeObj.name}.`);
			updateSession({ currentSpeaker: activeObj, speakers: updated });
		},
		[plannedSpeakers, activeSpeechForm, updateSession],
	);

	const goToPreviousSpeaker = () => {
		if (plannedSpeakers.length === 0) return;
		const baseIdx =
			currentSpeakerIndex !== -1
				? currentSpeakerIndex
				: plannedSpeakers.findIndex((s) => s.status === "active");
		const prevIndex = baseIdx > 0 ? baseIdx - 1 : 0;
		if (prevIndex === baseIdx && displaySpeaker) return;
		activateSpeakerAtIndex(prevIndex, baseIdx);
	};

	const goToNextSpeaker = () => {
		if (plannedSpeakers.length === 0) return;
		const baseIdx =
			currentSpeakerIndex !== -1
				? currentSpeakerIndex
				: plannedSpeakers.findIndex((s) => s.status === "active");
		const nextIndex =
			baseIdx === -1
				? 0
				: Math.min(baseIdx + 1, plannedSpeakers.length - 1);
		if (nextIndex === baseIdx && displaySpeaker) return;
		activateSpeakerAtIndex(nextIndex, baseIdx);
	};

	const allSpeakers = useMemo(() => {
		const map = parliamentarians.reduce((acc, p) => {
			const fullName = `${p.firstName} ${p.lastName}`.trim();
			if (!fullName) return acc;
			return {
				...acc,
				[fullName]: {
					club: p.clubName || "",
					role:
						Array.isArray(p.functions) && p.functions.length > 0
							? p.functions.join(", ")
							: "Parlamentarzysta",
				},
			};
		}, {});
		return { ...map, ...customSpeakers };
	}, [parliamentarians, customSpeakers]);

	const markSpeakerDone = (index) => {
		const updated = plannedSpeakers.map((s, i) =>
			i === index ? { ...s, status: "done" } : s,
		);
		setPlannedSpeakers(updated);
		const nextActive = updated.find((s) => s.status === "active");
		if (displaySpeaker && plannedSpeakers[index]?.name === displaySpeaker.name) {
			setDisplaySpeaker(nextActive || null);
			setSpeechStartedAt(nextActive ? Date.now() : null);
		}
		updateSession({ currentSpeaker: nextActive || null, speakers: updated });
	};

	const markSpeakerActive = (index) => {
		const baseIdx =
			currentSpeakerIndex !== -1
				? currentSpeakerIndex
				: plannedSpeakers.findIndex((s) => s.status === "active");
		activateSpeakerAtIndex(index, baseIdx);
	};

	const removeSpeaker = (index) => {
		if (
			!window.confirm(
				`Czy na pewno usunąć mówcę ${plannedSpeakers[index].name}?`,
			)
		) {
			return;
		}
		const updated = plannedSpeakers.filter((_, i) => i !== index);
		setPlannedSpeakers(updated);
		if (currentSpeakerIndex >= updated.length) {
			setCurrentSpeakerIndex(updated.length - 1);
		}
		const nextActive = updated.find((s) => s.status === "active");
		updateSession({ currentSpeaker: nextActive || null, speakers: updated });
	};

	const editSpeaker = (index, field, value) => {
		const updated = plannedSpeakers.map((s, i) =>
			i === index ? { ...s, [field]: value } : s,
		);
		setPlannedSpeakers(updated);

		const speakerName = updated[index]?.name;
		const speakerIndex = speakers.findIndex((s) => s.name === speakerName);

		if (speakerIndex !== -1) {
			const updatedSpeaker = { ...speakers[speakerIndex], [field]: value };
			const updatedSpeakers = speakers.map((s, i) =>
				i === speakerIndex ? updatedSpeaker : s,
			);
			setSpeakers(updatedSpeakers);

			fetch("/api/speakers", {
				method: "PUT",
				headers: getAuthHeaders(true),
				body: JSON.stringify(updatedSpeaker),
			}).catch((err) => console.error("Błąd aktualizacji mówcy:", err));

			if (displaySpeaker?.name === speakerName) {
				const nextDisp = { ...displaySpeaker, [field]: value };
				setDisplaySpeaker(nextDisp);
				updateSession({
					currentSpeaker: nextDisp,
					speakers: updated,
				});
			}
		}
	};

	useEffect(() => {
		async function fetchUser() {
			try {
				const response = await fetch("/api/auth/me", {
					headers: getAuthHeaders(),
				});
				if (response.ok) {
					const user = await response.json();
					const authorized = user.role === "admin" || user.role === "marshal";
					setIsAuthorized(authorized);
					setAdminMode(authorized);
				}
			} catch (err) {
				console.error("Błąd pobierania użytkownika:", err);
			}
		}
		fetchUser();
	}, [getAuthHeaders]);

	useEffect(() => {
		if (isPointDisabled || sessionMode !== "normal") return;
		const activeIndex = schedule.findIndex((item) => item.status === "active");
		if (activeIndex === -1) return;
		const activeItem = schedule[activeIndex];

		setDisplayPoint((prev) => {
			if (!prev) return prev;
			const newPoint = {
				number: String(activeIndex + 1),
				title: activeItem.title,
				type: prev.type,
			};
			if (
				newPoint.number !== prev.number ||
				newPoint.title !== prev.title ||
				newPoint.type !== prev.type
			) {
				setPointChanging(true);
				setTimeout(() => setPointChanging(false), 400);
				return newPoint;
			}
			return prev;
		});
	}, [schedule, sessionMode, isPointDisabled]);

	useEffect(() => {
		window.scrollTo({ top: 0, behavior: "instant" });
	}, []);

	useEffect(() => {
		async function fetchSessionData() {
			try {
				setLoading(true);
				setError("");

				const sessionRes = await fetch("/api/sessions/current", {
					headers: getAuthHeaders(),
				});
				if (!sessionRes.ok) throw new Error("Nie udało się pobrać sesji");
				const sessionData = await sessionRes.json();

				setSession(sessionData);
				applySessionData(sessionData);

				const speakersRes = await fetch("/api/speakers", {
					headers: getAuthHeaders(),
				});
				if (!speakersRes.ok) throw new Error("Nie udało się pobrać mówców");
				const speakersData = await speakersRes.json();
				setSpeakers(Array.isArray(speakersData) ? speakersData : []);

				const parlRes = await fetch("/api/parliamentarians", {
					headers: getAuthHeaders(),
				});
				if (!parlRes.ok) {
					throw new Error("Nie udało się pobrać parlamentarzystów");
				}
				const parlData = await parlRes.json();

				const rawSessionSpeakers =
					sessionData.speakers ?? sessionData.session_speakers;
				if (
					(!Array.isArray(rawSessionSpeakers) ||
						rawSessionSpeakers.length === 0) &&
					Array.isArray(speakersData) &&
					speakersData.length > 0
				) {
					const uniqueSpeakers = dedupeSpeakers(speakersData);
					const history = uniqueSpeakers.map((s, index) => ({
						name: s.name,
						club: s.club || "",
						role: s.role || "Parlamentarzysta",
						time: getCurrentTime(),
						status: index === 0 ? "active" : "waiting",
						speechForm: "Mówi",
					}));
					setPlannedSpeakers(history);
					setCurrentSpeakerIndex(0);
					setDisplaySpeaker(history[0]);
					setSpeakerBackup(history[0]);
					setSpeechStartedAt(Date.now());
				}

				setParliamentarians([
					...(parlData.parliamentarians || []),
					...(parlData.unaffiliated || []),
				]);
			} catch (err) {
				setError(err.message);
			} finally {
				setLoading(false);
			}
		}
		fetchSessionData();
	}, [getAuthHeaders, applySessionData]);

	const addSpeaker = async (speakerData) => {
		try {
			const response = await fetch("/api/speakers", {
				method: "POST",
				headers: getAuthHeaders(true),
				body: JSON.stringify(speakerData),
			});
			if (!response.ok) throw new Error("Nie udało się dodać mówcy");
			const data = await response.json();
			setSpeakers((prev) => [...prev, data]);
		} catch (err) {
			setError(err.message);
		}
	};

	const selectSpeaker = async (name) => {
		const trimmed = name.trim();
		if (!trimmed) return;
		if (sessionMode === "break") cancelBreak();
		if (sessionMode === "zo") cancelZO();

		const data = getSpeakerData(trimmed, customSpeakers);
		const newSpeaker = {
			name: trimmed,
			club: data.club || "",
			role: data.role || "Parlamentarzysta",
			time: getCurrentTime(),
			status: "active",
			speechForm: activeSpeechForm,
		};

		const alreadyInRegistry = speakers.some((s) => s.name === trimmed);
		if (!alreadyInRegistry) {
			try {
				const response = await fetch("/api/speakers", {
					method: "POST",
					headers: getAuthHeaders(true),
					body: JSON.stringify({
						name: trimmed,
						club: newSpeaker.club,
						role: newSpeaker.role,
					}),
				});
				if (response.ok) {
					const saved = await response.json();
					setSpeakers((prev) => [...prev, saved]);
				}
			} catch (err) {
				console.error("Nie udało się dodać mówcy do rejestru:", err);
			}
		}

		const updated = plannedSpeakers.map((s) =>
			s.status === "active" ? { ...s, status: "done" } : s,
		);
		const withoutDuplicate = updated.filter(
			(s) => String(s.name || "").trim().toLowerCase() !== trimmed.toLowerCase(),
		);
		const newPlannedSpeakers = [...withoutDuplicate, newSpeaker];
		setPlannedSpeakers(newPlannedSpeakers);
		setCurrentSpeakerIndex(newPlannedSpeakers.length - 1);
		setDisplaySpeaker(newSpeaker);
		setSpeakerBackup(newSpeaker);
		setIsSpeakerDisabled(false);
		setSpeechStartedAt(Date.now());
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setSessionMode("normal");
		setDraftSpeakerName("");
		setShowSuggestions(false);
		setNotice(`${activeSpeechForm}: ${trimmed}.`);

		updateSession({
			currentSpeaker: newSpeaker,
			speakers: newPlannedSpeakers,
		});
	};

	const addCustomSpeaker = async (e) => {
		e.preventDefault();
		const name = newSpeakerName.trim();
		if (!name) return;
		if (allSpeakers[name]) {
			window.alert("Taki mówca już istnieje!");
			return;
		}
		const speakerData = {
			name,
			club: newSpeakerClub.trim() || "",
			role: newSpeakerRole.trim() || "Parlamentarzysta",
		};
		await addSpeaker(speakerData);
		await selectSpeaker(name);
		setNewSpeakerName("");
		setNewSpeakerClub("");
		setNewSpeakerRole("Parlamentarzysta");
	};

	const startBreak = () => {
		if (sessionMode === "break") return;
		const activeIdx = schedule.findIndex((item) => item.status === "active");
		setScheduleBackup([...schedule]);
		setActiveIndexBackup(activeIdx);

		const now = getCurrentTime();
		const end = new Date();
		end.setMinutes(end.getMinutes() + 15);
		const endStr = end.toLocaleTimeString("pl-PL", {
			hour: "2-digit",
			minute: "2-digit",
		});
		setBreakEndTime(endStr);

		const breakItem = { time: now, title: "Przerwa", status: "waiting" };
		const newSchedule = [...schedule];
		const newMinutes = parseTimeToMinutes(now);
		let insertIndex = newSchedule.length;
		for (let i = newSchedule.length - 1; i >= 0; i--) {
			const currentMinutes = parseTimeToMinutes(newSchedule[i].time);
			if (currentMinutes <= newMinutes) {
				insertIndex = i + 1;
				break;
			}
		}
		newSchedule.splice(insertIndex, 0, breakItem);

		const updatedSchedule = newSchedule.map((item, idx) => {
			if (idx < insertIndex) return { ...item, status: "done" };
			if (idx === insertIndex) return { ...item, status: "active" };
			return { ...item, status: "waiting" };
		});

		setSchedule(updatedSchedule);
		const breakPoint = {
			number: "PRZERWA",
			title: "Przerwa",
			type: `do ${endStr}`,
		};
		setDisplayPoint(breakPoint);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		if (displaySpeaker) setSpeakerBackup(displaySpeaker);
		setDisplaySpeaker(null);
		setSpeechStartedAt(null);
		setSessionMode("break");
		setNotice(`Rozpoczęto przerwę (planowany koniec: ${endStr}).`);

		updateSession({
			schedule: updatedSchedule,
			sessionMode: "break",
			currentSpeaker: null,
			currentPoint: breakPoint,
		});
	};

	const confirmBreakEnd = () => {
		if (!breakEndTime) return;
		const updatedSchedule = schedule.map((item) =>
			item.status === "active"
				? { ...item, title: `Przerwa do ${breakEndTime}` }
				: item,
		);
		const nextPoint = {
			...displayPoint,
			title: `Przerwa do ${breakEndTime}`,
		};
		setSchedule(updatedSchedule);
		setDisplayPoint(nextPoint);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice(`Zaktualizowano godzinę końca przerwy na ${breakEndTime}.`);
		updateSession({ schedule: updatedSchedule, currentPoint: nextPoint });
	};

	const cancelBreak = () => {
		if (sessionMode !== "break") return;
		const restoredSchedule = scheduleBackup || schedule;
		setSchedule(restoredSchedule);
		setScheduleBackup(null);
		setActiveIndexBackup(null);
		setBreakEndTime("");
		setSessionMode("normal");
		setIsPointDisabled(false);
		const restoredSpeaker = session?.currentSpeaker ?? speakerBackup ?? null;
		setDisplaySpeaker(restoredSpeaker);
		setIsSpeakerDisabled(!restoredSpeaker);
		setSpeechStartedAt(restoredSpeaker ? Date.now() : null);
		setDisplayPoint(session?.currentPoint ?? null);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Anulowano przerwę i przywrócono harmonogram.");
		updateSession({
			schedule: restoredSchedule,
			sessionMode: "normal",
			currentSpeaker: restoredSpeaker,
		});
	};

	const setOrganizationalTeam = () => {
		if (sessionMode === "zo") return;
		if (sessionMode === "break") cancelBreak();
		const activeIdx = schedule.findIndex((item) => item.status === "active");
		setScheduleBackup([...schedule]);
		setActiveIndexBackup(activeIdx);

		const neutralSchedule = schedule.map((item) => ({
			...item,
			status: "waiting",
		}));
		setSchedule(neutralSchedule);

		const zoPoint = {
			number: "ZO",
			title: "Zespół Organizacyjny",
			type: zoContent,
		};
		setDisplayPoint(zoPoint);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);

		const zoSpeaker = {
			name: "Marcin Adamcewicz",
			club: "",
			role: "Koordynator Główny",
			time: getCurrentTime(),
			speechForm: activeSpeechForm,
		};
		setDisplaySpeaker(zoSpeaker);
		setSpeakerBackup(zoSpeaker);
		setIsSpeakerDisabled(false);
		setSpeechStartedAt(Date.now());
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setSessionMode("zo");
		setNotice("Włączono tryb Zespołu Organizacyjnego.");

		updateSession({
			schedule: neutralSchedule,
			sessionMode: "zo",
			currentSpeaker: zoSpeaker,
		});
	};

	const cancelZO = () => {
		if (sessionMode !== "zo" || !scheduleBackup) return;
		setSchedule(scheduleBackup);
		setScheduleBackup(null);
		setActiveIndexBackup(null);
		setSessionMode("normal");
		const restoredSpeaker = session?.currentSpeaker ?? null;
		setDisplaySpeaker(restoredSpeaker);
		setSpeechStartedAt(restoredSpeaker ? Date.now() : null);
		setDisplayPoint(session?.currentPoint ?? null);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Zakończono tryb Zespołu Organizacyjnego.");
		updateSession({
			schedule: scheduleBackup,
			sessionMode: "normal",
			currentSpeaker: restoredSpeaker,
		});
	};

	const addScheduleItem = (itemTime, itemTitle) => {
		if (!itemTitle.trim()) return;
		const resolvedTime =
			itemTime && itemTime.trim() ? itemTime.trim() : getCurrentTime();
		const newItem = {
			time: resolvedTime,
			title: itemTitle.trim(),
			status: "waiting",
		};
		let newSchedule;
		if (!resolvedTime || resolvedTime === "Nowy") {
			newSchedule = [...schedule, newItem];
		} else {
			const newMinutes = parseTimeToMinutes(resolvedTime);
			let insertIndex = schedule.length;
			for (let i = schedule.length - 1; i >= 0; i--) {
				const currentMinutes = parseTimeToMinutes(schedule[i].time);
				if (currentMinutes <= newMinutes) {
					insertIndex = i + 1;
					break;
				}
			}
			newSchedule = [...schedule];
			newSchedule.splice(insertIndex, 0, newItem);
		}
		setSchedule(newSchedule);
		syncDisplayPointWithSchedule(newSchedule, displayPoint);
		setNotice(`Dodano punkt: ${newItem.title} (${newItem.time}).`);
		updateSession({ schedule: newSchedule });
	};

	const removeScheduleItem = (index) => {
		if (!window.confirm("Czy na pewno usunąć ten punkt?")) return;
		const newSchedule = schedule.filter((_, i) => i !== index);
		setSchedule(newSchedule);
		setNotice("Usunięto punkt z harmonogramu.");
		updateSession({ schedule: newSchedule });
	};

	const moveScheduleItem = (index, direction) => {
		const newIndex = index + direction;
		if (newIndex < 0 || newIndex >= schedule.length) return;
		const newSchedule = [...schedule];
		[newSchedule[index], newSchedule[newIndex]] = [
			newSchedule[newIndex],
			newSchedule[index],
		];
		setSchedule(newSchedule);
		updateSession({ schedule: newSchedule });
	};

	const setActiveItem = (index) => {
		if (sessionMode === "zo") return;
		const newSchedule = schedule.map((item, i) => {
			if (i < index) return { ...item, status: "done" };
			if (i === index) return { ...item, status: "active" };
			return { ...item, status: "waiting" };
		});
		setSchedule(newSchedule);
		syncDisplayPointWithSchedule(newSchedule, displayPoint);
		updateSession({ schedule: newSchedule });
	};

	const nextItem = () => {
		if (sessionMode === "zo") return;
		const activeIndex = schedule.findIndex((item) => item.status === "active");
		if (activeIndex < schedule.length - 1) setActiveItem(activeIndex + 1);
	};

	const prevItem = () => {
		if (sessionMode === "zo") return;
		const activeIndex = schedule.findIndex((item) => item.status === "active");
		if (activeIndex > 0) setActiveItem(activeIndex - 1);
	};

	const jumpToActiveScheduleItem = () => {
		setScheduleFilter("all");
		setSectionTab("schedule");
		setTimeout(() => {
			activeScheduleRowRef.current?.scrollIntoView({
				behavior: "smooth",
				block: "center",
			});
		}, 60);
	};

	const saveZOContent = () => {
		setIsEditingZO(false);
		if (sessionMode === "zo") {
			const updatedPoint = { ...displayPoint, type: zoContent };
			setDisplayPoint(updatedPoint);
			updateSession({ currentPoint: updatedPoint, zoContent });
		}
	};

	const handleScheduleFieldChange = (index, field, value) => {
		const newSchedule = schedule.map((item, i) =>
			i === index ? { ...item, [field]: value } : item,
		);
		setSchedule(newSchedule);
		updateSessionDebounced({ schedule: newSchedule });
	};

	const speakerNames = Object.keys(allSpeakers);
	const autocompleteSpeakers = speakerNames.filter((name) =>
		name.toLowerCase().includes(draftSpeakerName.toLowerCase()),
	);

	const availableClubs = useMemo(() => {
		const clubs = new Set();
		for (const s of plannedSpeakers) {
			const c = String(s.club || "").trim();
			if (c) clubs.add(c);
		}
		return Array.from(clubs).sort((a, b) => a.localeCompare(b, "pl"));
	}, [plannedSpeakers]);

	const filteredPlannedSpeakers = useMemo(() => {
		const q = speakerSearch.trim().toLowerCase();
		return plannedSpeakers
			.map((s, originalIndex) => ({ ...s, originalIndex }))
			.filter((s) => {
				const matchesStatus =
					speakerStatusFilter === "all" || s.status === speakerStatusFilter;
				if (!matchesStatus) return false;

				const matchesClub =
					speakerClubFilter === "all" ||
					String(s.club || "").trim() === speakerClubFilter;
				if (!matchesClub) return false;

				if (!q) return true;
				return `${s.name ?? ""} ${s.role ?? ""} ${s.club ?? ""}`
					.toLowerCase()
					.includes(q);
			});
	}, [plannedSpeakers, speakerSearch, speakerStatusFilter, speakerClubFilter]);

	const visibleSpeakers = useMemo(
		() => filteredPlannedSpeakers.slice(0, visibleLimit),
		[filteredPlannedSpeakers, visibleLimit],
	);

	const filteredSchedule = useMemo(() => {
		return schedule
			.map((item, originalIndex) => ({ ...item, originalIndex }))
			.filter(
				(item) => scheduleFilter === "all" || item.status === scheduleFilter,
			);
	}, [schedule, scheduleFilter]);

	const scheduleStats = useMemo(() => {
		let done = 0;
		let waiting = 0;
		let crossed = 0;
		for (const item of schedule) {
			if (item.status === "done") done += 1;
			else if (item.status === "crossed" || item.status === "disabled") crossed += 1;
			else waiting += 1;
		}
		return { done, waiting, crossed, total: schedule.length };
	}, [schedule]);

	const showSpeaker = sessionMode !== "break" && displaySpeaker !== null;
	const remainingSpeakersCount = plannedSpeakers.filter(
		(s) => s.status !== "done",
	).length;
	const activeScheduleIndex = schedule.findIndex(
		(item) => item.status === "active",
	);
	const activeScheduleItem =
		activeScheduleIndex !== -1 ? schedule[activeScheduleIndex] : null;
	const scheduleCountLabel = `${schedule.length} ${pluralize(
		schedule.length,
		"punkt",
		"punkty",
		"punktów",
	)}`;

	const sessionModeBadge =
		sessionMode === "break"
			? { label: "Przerwa", tone: "warn" }
			: sessionMode === "zo"
				? { label: "Zespół Organizacyjny", tone: "neutral" }
				: { label: "Na żywo", tone: "ok" };

	const renderModeControls = () => {
		if (sessionMode === "break") {
			return (
				<div className={styles.modeBar}>
					<label className={styles.field}>
						<span className={styles.fieldLabel}>Przerwa do (godz.)</span>
						<input
							type="time"
							value={breakEndTime}
							onChange={(e) => setBreakEndTime(e.target.value)}
							className={styles.input}
							step="60"
						/>
					</label>
					<div className={styles.itemActions}>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnPrimary}`}
							onClick={confirmBreakEnd}
						>
							<Check size={15} />
							Zatwierdź godzinę
						</button>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnGhost}`}
							onClick={cancelBreak}
						>
							<X size={15} />
							Zakończ przerwę
						</button>
					</div>
				</div>
			);
		}

		if (sessionMode === "zo") {
			return (
				<div className={styles.modeBar}>
					{isEditingZO ? (
						<label className={styles.field}>
							<span className={styles.fieldLabel}>Komunikat ZO</span>
							<input
								type="text"
								value={zoContent}
								onChange={(e) => setZoContent(e.target.value)}
								className={styles.input}
							/>
						</label>
					) : (
						<span className={styles.modeText}>Komunikat ZO: {zoContent}</span>
					)}
					<div className={styles.itemActions}>
						{isEditingZO ? (
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={saveZOContent}
							>
								Zapisz
							</button>
						) : (
							<button
								type="button"
								className={`${styles.btn} ${styles.btnSecondary}`}
								onClick={() => setIsEditingZO(true)}
							>
								Edytuj komunikat
							</button>
						)}
						<button
							type="button"
							className={`${styles.btn} ${styles.btnGhost}`}
							onClick={cancelZO}
						>
							Wyłącz tryb ZO
						</button>
					</div>
				</div>
			);
		}

		return (
			<div className={styles.itemActions}>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnSecondary}`}
					onClick={startBreak}
				>
					Przerwa (15 min)
				</button>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnSecondary}`}
					onClick={setOrganizationalTeam}
				>
					Zespół Organizacyjny
				</button>
				{!isPointDisabled && displayPoint && (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnGhost}`}
						onClick={disableCurrentPoint}
					>
						<Minus size={15} />
						Ukryj punkt
					</button>
				)}
				{isPointDisabled && scheduleBackup && (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnSecondary}`}
						onClick={restoreCurrentPoint}
					>
						Przywróć punkt
					</button>
				)}
			</div>
		);
	};

	const renderSpeakersPanel = () => (
		<div className={styles.panelStack}>
			{adminMode && (
				<div className={styles.card}>
					<div className={styles.cardHead}>
						<h2 className={styles.cardTitle}>Wybór mówcy i forma wystąpienia</h2>
						<span className={styles.cardMeta}>
							{speakerNames.length} w bazie · {plannedSpeakers.length} na liście
						</span>
					</div>

					<div className={styles.row}>
						<label className={styles.field}>
							<span className={styles.fieldLabel}>Forma wystąpienia</span>
							<select
								value={speechForm}
								onChange={(e) => handleSpeechFormChange(e.target.value)}
								className={styles.select}
							>
								{SPEECH_FORMS.map((form) => (
									<option key={form} value={form}>
										{form}
									</option>
								))}
								<option value="__custom__">Inna forma…</option>
							</select>
						</label>

						{speechForm === "__custom__" && (
							<label className={styles.field}>
								<span className={styles.fieldLabel}>Własna forma</span>
								<input
									type="text"
									value={customSpeechForm}
									onChange={(e) => handleCustomSpeechFormChange(e.target.value)}
									placeholder="np. Głos w dyskusji"
									className={styles.input}
								/>
							</label>
						)}
					</div>

					<div className={styles.row}>
						<div className={`${styles.field} ${styles.autocompleteWrap}`}>
							<label className={styles.fieldLabel} htmlFor="speaker-search-input">
								Wskaż mówcę z listy
							</label>
							<input
								id="speaker-search-input"
								type="text"
								value={draftSpeakerName}
								onChange={(e) => {
									setDraftSpeakerName(e.target.value);
									setShowSuggestions(true);
								}}
								onFocus={() => setShowSuggestions(true)}
								onBlur={() => {
									blurTimer.current = setTimeout(
										() => setShowSuggestions(false),
										150,
									);
								}}
								placeholder="Wpisz imię i nazwisko lub wybierz z listy…"
								className={styles.input}
								autoComplete="off"
							/>
							{showSuggestions && autocompleteSpeakers.length > 0 && (
								<ul className={styles.suggestions}>
									{autocompleteSpeakers.slice(0, 12).map((name) => {
										const info = allSpeakers[name];
										return (
											<li key={name}>
												<button
													type="button"
													className={styles.suggestionBtn}
													onMouseDown={() => selectSpeaker(name)}
												>
													<strong>{name}</strong>
													<span>
														{[info?.club, info?.role].filter(Boolean).join(" · ")}
													</span>
												</button>
											</li>
										);
									})}
								</ul>
							)}
						</div>

						<div className={styles.itemActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								onClick={() => selectSpeaker(draftSpeakerName)}
								disabled={!draftSpeakerName.trim()}
							>
								Ustaw mówcę ({activeSpeechForm})
							</button>
							{showSpeaker && (
								<button
									type="button"
									className={`${styles.btn} ${styles.btnGhost}`}
									onClick={disableCurrentSpeaker}
									title="Ukrywa mówcę na ekranie, ale zachowuje aktualny punkt obrad"
								>
									<UserX size={15} />
									Wyłącz mówcę (zachowaj punkt)
								</button>
							)}
							{!showSpeaker && speakerBackup && sessionMode !== "break" && (
								<button
									type="button"
									className={`${styles.btn} ${styles.btnSecondary}`}
									onClick={restoreCurrentSpeaker}
								>
									<UserCheck size={15} />
									Przywróć: {speakerBackup.name}
								</button>
							)}
						</div>
					</div>

					<form onSubmit={addCustomSpeaker} className={styles.subform}>
						<span className={styles.subformTitle}>
							Dodaj nowego mówcę poza listą parlamentarzystów
						</span>
						<div className={styles.row3}>
							<input
								type="text"
								value={newSpeakerName}
								onChange={(e) => setNewSpeakerName(e.target.value)}
								placeholder="Imię i nazwisko"
								className={styles.input}
							/>
							<input
								type="text"
								value={newSpeakerClub}
								onChange={(e) => setNewSpeakerClub(e.target.value)}
								placeholder="Klub / koło (opcjonalnie)"
								className={styles.input}
							/>
							<input
								type="text"
								value={newSpeakerRole}
								onChange={(e) => setNewSpeakerRole(e.target.value)}
								placeholder="Funkcja / rola"
								className={styles.input}
							/>
						</div>
						<div className={styles.itemActions}>
							<button
								type="submit"
								className={`${styles.btn} ${styles.btnSecondary}`}
								disabled={!newSpeakerName.trim()}
							>
								Dodaj i wywołaj
							</button>
						</div>
					</form>
				</div>
			)}

			<div className={styles.card}>
				<div className={styles.cardHead}>
					<h2 className={styles.cardTitle}>Lista mówców</h2>
					<span className={styles.cardMeta}>
						Pozostało {remainingSpeakersCount} z {plannedSpeakers.length}
					</span>
				</div>

				<div className={styles.toolbar}>
					<div className={styles.segmented}>
						{[
							{ id: "all", label: `Wszyscy (${plannedSpeakers.length})` },
							{
								id: "active",
								label: `Aktywni (${plannedSpeakers.filter((s) => s.status === "active").length})`,
							},
							{
								id: "waiting",
								label: `Oczekujący (${plannedSpeakers.filter((s) => s.status === "waiting").length})`,
							},
							{
								id: "done",
								label: `Wystąpili (${plannedSpeakers.filter((s) => s.status === "done").length})`,
							},
						].map((tab) => (
							<button
								key={tab.id}
								type="button"
								className={`${styles.segBtn} ${speakerStatusFilter === tab.id ? styles.segBtnActive : ""}`}
								onClick={() => setSpeakerStatusFilter(tab.id)}
							>
								{tab.label}
							</button>
						))}
					</div>

					<div className={styles.row}>
						<select
							value={speakerClubFilter}
							onChange={(e) => setSpeakerClubFilter(e.target.value)}
							className={styles.select}
							aria-label="Filtruj po klubie"
						>
							<option value="all">Wszystkie kluby</option>
							{availableClubs.map((club) => (
								<option key={club} value={club}>
									{club}
								</option>
							))}
						</select>

						<div className={styles.searchWrap}>
							<Search size={15} className={styles.searchIcon} />
							<input
								type="text"
								value={speakerSearch}
								onChange={(e) => setSpeakerSearch(e.target.value)}
								placeholder="Szukaj po nazwisku, klubie lub funkcji…"
								className={styles.searchInput}
							/>
						</div>
					</div>
				</div>

				{filteredPlannedSpeakers.length === 0 ? (
					<div className={styles.empty}>
						<p>Brak mówców spełniających wybrane kryteria.</p>
						{(speakerSearch ||
							speakerStatusFilter !== "all" ||
							speakerClubFilter !== "all") && (
								<button
									type="button"
									className={`${styles.btn} ${styles.btnGhost}`}
									onClick={() => {
										setSpeakerSearch("");
										setSpeakerStatusFilter("all");
										setSpeakerClubFilter("all");
									}}
								>
									Wyczyść filtry
								</button>
							)}
					</div>
				) : (
					<>
						<ul className={styles.list}>
							{visibleSpeakers.map((s) => {
								const idx = s.originalIndex;
								const meta =
									SPEAKER_STATUS_META[s.status] || SPEAKER_STATUS_META.waiting;
								const badgeLabel =
									s.status === "active"
										? s.speechForm || activeSpeechForm
										: meta.label;
								return (
									<li
										key={`${s.name}-${idx}`}
										className={`${styles.item} ${styles[`item--${meta.itemMod}`]}`}
									>
										<div className={styles.itemMain}>
											<span className={styles.itemIndex}>#{idx + 1}</span>
											{s.time && <span className={styles.itemTime}>{s.time}</span>}
											<div className={styles.itemTitleBlock}>
												{adminMode ? (
													<input
														type="text"
														value={s.name}
														onChange={(e) =>
															editSpeaker(idx, "name", e.target.value)
														}
														className={styles.inlineInput}
													/>
												) : (
													<span className={styles.itemTitle}>{s.name}</span>
												)}
												<span className={styles.itemSub}>
													{[s.club, s.role].filter(Boolean).join(" · ")}
												</span>
											</div>
										</div>

										<div className={styles.itemMeta}>
											<StatusPill label={badgeLabel} tone={meta.tone} />
											{adminMode && (
												<div className={styles.itemActions}>
													{s.status !== "active" && (
														<button
															type="button"
															className={`${styles.btn} ${styles.btnSecondary}`}
															onClick={() => markSpeakerActive(idx)}
															title="Wywołaj mówcę jako aktywnego"
														>
															<Mic size={14} />
															Wywołaj
														</button>
													)}
													{s.status !== "done" && (
														<button
															type="button"
															className={`${styles.btn} ${styles.btnGhost}`}
															onClick={() => markSpeakerDone(idx)}
														>
															Zakończ
														</button>
													)}
													<button
														type="button"
														className={`${styles.btn} ${styles.btnGhost}`}
														onClick={() => removeSpeaker(idx)}
														aria-label={`Usuń ${s.name}`}
													>
														<Trash2 size={14} />
													</button>
												</div>
											)}
										</div>
									</li>
								);
							})}
						</ul>

						{filteredPlannedSpeakers.length > visibleLimit && (
							<div className={styles.listFooter}>
								<span className={styles.cardMeta}>
									Wyświetlono {visibleSpeakers.length} z{" "}
									{filteredPlannedSpeakers.length}
								</span>
								<button
									type="button"
									className={`${styles.btn} ${styles.btnSecondary}`}
									onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
								>
									Pokaż kolejne ({filteredPlannedSpeakers.length - visibleLimit})
								</button>
							</div>
						)}
					</>
				)}
			</div>
		</div>
	);

	const renderSchedulePanel = () => (
		<div className={styles.panelStack}>
			<div className={styles.card}>
				<div className={styles.cardHead}>
					<div>
						<h2 className={styles.cardTitle}>Harmonogram obrad</h2>
						<span className={styles.cardMeta}>
							Zrealizowano: {scheduleStats.done} · Oczekuje:{" "}
							{scheduleStats.waiting} · Wykreślono: {scheduleStats.crossed}
						</span>
					</div>
					<div className={styles.itemActions}>
						{activeScheduleIndex !== -1 && (
							<button
								type="button"
								className={`${styles.btn} ${styles.btnSecondary}`}
								onClick={jumpToActiveScheduleItem}
							>
								<LocateFixed size={14} />
								Aktywny punkt (#{activeScheduleIndex + 1})
							</button>
						)}
						<span className={styles.cardMeta}>{scheduleCountLabel}</span>
					</div>
				</div>

				<div className={styles.toolbar}>
					<div className={styles.segmented}>
						{[
							{ id: "all", label: "Wszystkie" },
							{ id: "active", label: "Aktywne" },
							{ id: "waiting", label: "Oczekujące" },
							{ id: "done", label: "Zrealizowane" },
							{ id: "crossed", label: "Wykreślone" },
						].map((tab) => (
							<button
								key={tab.id}
								type="button"
								className={`${styles.segBtn} ${scheduleFilter === tab.id ? styles.segBtnActive : ""}`}
								onClick={() => setScheduleFilter(tab.id)}
							>
								{tab.label}
							</button>
						))}
					</div>

					{adminMode && (
						<div className={styles.itemActions}>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() => addScheduleItem(getCurrentTime(), "Przerwa")}
							>
								+ Przerwa
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() =>
									addScheduleItem(getCurrentTime(), "Blok głosowań")
								}
							>
								+ Blok głosowań
							</button>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() =>
									addScheduleItem(getCurrentTime(), "Komunikat")
								}
							>
								+ Komunikat
							</button>
						</div>
					)}
				</div>

				{adminMode && (
					<form
						onSubmit={(e) => {
							e.preventDefault();
							if (!newPointTitle.trim()) return;
							addScheduleItem(newPointTime, newPointTitle);
							setNewPointTime("");
							setNewPointTitle("");
						}}
						className={styles.addRow}
					>
						<input
							type="time"
							value={newPointTime}
							onChange={(e) => setNewPointTime(e.target.value)}
							className={styles.input}
							step="60"
						/>
						<input
							type="text"
							value={newPointTitle}
							onChange={(e) => setNewPointTitle(e.target.value)}
							placeholder="Nowy punkt porządku obrad…"
							className={styles.input}
						/>
						<button
							type="submit"
							className={`${styles.btn} ${styles.btnPrimary}`}
							disabled={!newPointTitle.trim()}
						>
							Dodaj punkt
						</button>
					</form>
				)}

				{filteredSchedule.length === 0 ? (
					<p className={styles.empty}>Brak punktów w harmonogramie.</p>
				) : (
					<ul className={styles.list}>
						{filteredSchedule.map((item) => {
							const idx = item.originalIndex;
							const meta =
								SCHEDULE_STATUS_META[item.status] || SCHEDULE_STATUS_META.waiting;
							const isCurrentRow = item.status === "active";
							return (
								<li
									key={`${item.time}-${idx}`}
									ref={isCurrentRow ? activeScheduleRowRef : null}
									className={`${styles.item} ${styles[`item--${meta.itemMod}`]}`}
								>
									<div className={styles.itemMain}>
										<span className={styles.itemIndex}>#{idx + 1}</span>
										{adminMode ? (
											<input
												type="text"
												value={item.time}
												onChange={(e) =>
													handleScheduleFieldChange(idx, "time", e.target.value)
												}
												className={`${styles.inlineInput} ${styles.inlineTime}`}
											/>
										) : (
											<span className={styles.itemTime}>{item.time}</span>
										)}
										{adminMode ? (
											<input
												type="text"
												value={item.title}
												onChange={(e) =>
													handleScheduleFieldChange(idx, "title", e.target.value)
												}
												className={styles.inlineInput}
											/>
										) : (
											<span className={styles.itemTitle}>{item.title}</span>
										)}
									</div>

									<div className={styles.itemMeta}>
										<StatusPill label={meta.label} tone={meta.tone} />
										{adminMode && (
											<div className={styles.itemActions}>
												{item.status !== "active" &&
													item.status !== "crossed" && (
														<button
															type="button"
															className={`${styles.btn} ${styles.btnSecondary}`}
															onClick={() => setActiveItem(idx)}
														>
															Aktywuj
														</button>
													)}
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => toggleCrossItem(idx)}
													title={
														item.status === "crossed"
															? "Przywróć punkt"
															: "Wykreśl punkt"
													}
												>
													{item.status === "crossed" ? "Przywróć" : "Wykreśl"}
												</button>
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => moveScheduleItem(idx, -1)}
													disabled={idx === 0}
													aria-label="Przesuń w górę"
												>
													<ArrowUp size={14} />
												</button>
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => moveScheduleItem(idx, 1)}
													disabled={idx === schedule.length - 1}
													aria-label="Przesuń w dół"
												>
													<ArrowDown size={14} />
												</button>
												<button
													type="button"
													className={`${styles.btn} ${styles.btnGhost}`}
													onClick={() => removeScheduleItem(idx)}
													aria-label="Usuń punkt"
												>
													<Trash2 size={14} />
												</button>
											</div>
										)}
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</div>
		</div>
	);

	if (loading) {
		return (
			<div className={styles.page}>
				<div className={styles.container}>
					<div className={styles.stateBox}>Ładowanie szczegółów posiedzenia…</div>
				</div>
			</div>
		);
	}
	return (
		<div className={styles.page}>
			<div className={styles.container}>
				<div className={styles.topBar}>
					<div className={styles.connection}>
						<span
							className={`${styles.dot} ${isConnected ? styles.dotLive : styles.dotIdle}`}
						/>
						<span>{isConnected ? "Połączono na żywo" : "Tryb offline"}</span>
					</div>
				</div>

				<header className={styles.header}>
					<div>
						<h1 className={styles.title}>{title || "Szczegóły posiedzenia"}</h1>
						<p className={styles.subtitle}>
							{date ? `${date} · ` : ""}
							{scheduleCountLabel} · {remainingSpeakersCount} z{" "}
							{plannedSpeakers.length} mówców
						</p>
					</div>

					<div className={styles.headerActions}>
						<StatusPill
							label={sessionModeBadge.label}
							tone={sessionModeBadge.tone}
						/>
						{isAuthorized && (
							<button
								type="button"
								className={`${styles.btn} ${adminMode ? styles.btnPrimary : styles.btnSecondary}`}
								onClick={() => setAdminMode((prev) => !prev)}
							>
								<Pencil size={14} />
								{adminMode ? "Tryb prowadzenia" : "Podgląd"}
							</button>
						)}
					</div>
				</header>

				{notice && (
					<div className={styles.notice} role="status">
						<span>{notice}</span>
						<button
							type="button"
							className={styles.noticeClose}
							onClick={() => setNotice("")}
							aria-label="Zamknij komunikat"
						>
							<X size={14} />
						</button>
					</div>
				)}

				{error && (
					<div className={`${styles.notice} ${styles.noticeError}`} role="alert">
						<span>{error}</span>
						<button
							type="button"
							className={styles.noticeClose}
							onClick={() => setError("")}
							aria-label="Zamknij błąd"
						>
							<X size={14} />
						</button>
					</div>
				)}

				<nav className={styles.tabs} aria-label="Sekcje posiedzenia">
					{[
						{ id: "overview", label: "Na żywo" },
						{
							id: "speakers",
							label: `Mówcy (${plannedSpeakers.length})`,
						},
						{ id: "schedule", label: `Harmonogram (${schedule.length})` },
					].map((tab) => (
						<button
							key={tab.id}
							type="button"
							className={`${styles.tab} ${sectionTab === tab.id ? styles.tabActive : ""}`}
							onClick={() => setSectionTab(tab.id)}
						>
							{tab.label}
						</button>
					))}
				</nav>

				{sectionTab === "overview" && (
					<div className={styles.overviewGrid}>
						<section
							className={`${styles.liveCard} ${pointChanging ? styles.isChanging : ""}`}
						>
							<div className={styles.cardHead}>
								<span className={styles.liveLabel}>Aktualny punkt obrad</span>
								{displayPoint?.number && (
									<span className={styles.pointNum}>#{displayPoint.number}</span>
								)}
							</div>

							{displayPoint ? (
								<>
									<p className={styles.pointTitle}>{displayPoint.title}</p>
									{displayPoint.type && (
										<p className={styles.pointType}>{displayPoint.type}</p>
									)}
								</>
							) : (
								<p className={styles.emptyInline}>
									{isPointDisabled
										? "Wyświetlanie punktu zostało ukryte."
										: "Brak aktywnego punktu obrad."}
								</p>
							)}

							{adminMode && (
								<div className={styles.liveNav}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnSecondary}`}
										onClick={prevItem}
										disabled={sessionMode === "zo" || activeScheduleIndex <= 0}
									>
										<ChevronLeft size={16} />
										Poprzedni punkt
									</button>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										onClick={nextItem}
										disabled={
											sessionMode === "zo" ||
											activeScheduleIndex === -1 ||
											activeScheduleIndex >= schedule.length - 1
										}
									>
										Następny punkt
										<ChevronRight size={16} />
									</button>
									{!isPointDisabled && sessionMode !== "break" && sessionMode !== "zo" && (
										<button
											type="button"
											className={`${styles.btn} ${styles.btnGhost}`}
											onClick={disableCurrentPoint}
										>
											<Minus size={15} />
											Ukryj punkt
										</button>
									)}
									{isPointDisabled && scheduleBackup && (
										<button
											type="button"
											className={`${styles.btn} ${styles.btnSecondary}`}
											onClick={restoreCurrentPoint}
										>
											Przywróć punkt
										</button>
									)}
								</div>
							)}
						</section>

						<section
							className={`${styles.liveCard} ${speakerChanging ? styles.isChanging : ""}`}
						>
							<div className={styles.cardHead}>
								<span className={styles.liveLabel}>
									{showSpeaker
										? displaySpeaker.speechForm || activeSpeechForm
										: "Mówca"}
								</span>
								<div className={styles.itemActions}>
									{showSpeaker && (
										<span className={styles.cardMeta}>
											<Clock
												size={13}
												style={{ verticalAlign: "-2px", marginRight: "4px" }}
											/>
											{formatElapsedDuration(elapsedSeconds)}
										</span>
									)}
									{showSpeaker?.time && (
										<span className={styles.itemTime}>{displaySpeaker.time}</span>
									)}
								</div>
							</div>

							{showSpeaker ? (
								<>
									<p className={styles.speakerName}>{displaySpeaker.name}</p>
									<p className={styles.speakerMeta}>
										{[displaySpeaker.club, displaySpeaker.role]
											.filter(Boolean)
											.join(" · ") || "Parlamentarzysta"}
									</p>
								</>
							) : (
								<p className={styles.emptyInline}>
									{sessionMode === "break"
										? "Trwa przerwa w obradach."
										: isSpeakerDisabled && speakerBackup
											? `Mówca (${speakerBackup.name}) wyłączony — punkt obrad zachowany.`
											: "Brak aktywnego mówcy."}
								</p>
							)}

							{adminMode && (
								<div className={styles.liveNav}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnSecondary}`}
										onClick={goToPreviousSpeaker}
										disabled={plannedSpeakers.length === 0}
									>
										<ChevronLeft size={16} />
										Poprzedni mówca
									</button>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										onClick={goToNextSpeaker}
										disabled={plannedSpeakers.length === 0}
									>
										Następny mówca
										<ChevronRight size={16} />
									</button>
									{showSpeaker && (
										<button
											type="button"
											className={`${styles.btn} ${styles.btnGhost}`}
											onClick={disableCurrentSpeaker}
										>
											<UserX size={15} />
											Wyłącz mówcę
										</button>
									)}
									{!showSpeaker && speakerBackup && sessionMode !== "break" && (
										<button
											type="button"
											className={`${styles.btn} ${styles.btnSecondary}`}
											onClick={restoreCurrentSpeaker}
										>
											<UserCheck size={15} />
											Przywróć mówcę
										</button>
									)}
								</div>
							)}
						</section>

						{adminMode && (
							<section className={`${styles.card} ${styles.spanFull}`}>
								<div className={styles.cardHead}>
									<h2 className={styles.cardTitle}>Sterowanie przebiegiem</h2>
									<span className={styles.cardMeta}>
										Tryb: {sessionModeBadge.label} · Forma:{" "}
										{activeSpeechForm}
									</span>
								</div>
								{renderModeControls()}
							</section>
						)}

						<section className={styles.card}>
							<div className={styles.cardHead}>
								<h2 className={styles.cardTitle}>Następni mówcy</h2>
								<button
									type="button"
									className={styles.linkBtn}
									onClick={() => setSectionTab("speakers")}
								>
									Pełna lista ({plannedSpeakers.length})
								</button>
							</div>
							{plannedSpeakers.filter((s) => s.status !== "done").length ===
								0 ? (
								<p className={styles.emptyInline}>
									Brak oczekujących mówców w kolejce.
								</p>
							) : (
								<ul className={styles.compactList}>
									{plannedSpeakers
										.map((s, originalIndex) => ({ ...s, originalIndex }))
										.filter((s) => s.status !== "done")
										.slice(0, 5)
										.map((s) => {
											const meta =
												SPEAKER_STATUS_META[s.status] ||
												SPEAKER_STATUS_META.waiting;
											return (
												<li
													key={`${s.name}-${s.originalIndex}`}
													className={styles.compactItem}
												>
													<div>
														<strong>{s.name}</strong>
														{s.club && (
															<span className={styles.muted}> · {s.club}</span>
														)}
													</div>
													<div className={styles.itemActions}>
														{adminMode && s.status !== "active" && (
															<button
																type="button"
																className={`${styles.btn} ${styles.btnGhost}`}
																onClick={() => markSpeakerActive(s.originalIndex)}
															>
																Wywołaj
															</button>
														)}
														<StatusPill label={meta.label} tone={meta.tone} />
													</div>
												</li>
											);
										})}
								</ul>
							)}
						</section>

						<section className={styles.card}>
							<div className={styles.cardHead}>
								<h2 className={styles.cardTitle}>Porządek obrad</h2>
								<button
									type="button"
									className={styles.linkBtn}
									onClick={() => setSectionTab("schedule")}
								>
									Pełny harmonogram ({schedule.length})
								</button>
							</div>
							{schedule.length === 0 ? (
								<p className={styles.emptyInline}>
									Harmonogram nie został jeszcze uzupełniony.
								</p>
							) : (
								<ul className={styles.compactList}>
									{schedule.slice(0, 6).map((item, idx) => {
										const meta =
											SCHEDULE_STATUS_META[item.status] ||
											SCHEDULE_STATUS_META.waiting;
										return (
											<li
												key={`${item.time}-${idx}`}
												className={styles.compactItem}
											>
												<div className={styles.compactScheduleMain}>
													<span className={styles.itemTime}>{item.time}</span>
													<span
														className={
															item.status === "crossed"
																? styles.crossedText
																: undefined
														}
													>
														{item.title}
													</span>
												</div>
												<StatusPill label={meta.label} tone={meta.tone} />
											</li>
										);
									})}
								</ul>
							)}
						</section>
					</div>
				)}

				{sectionTab === "speakers" && renderSpeakersPanel()}
				{sectionTab === "schedule" && renderSchedulePanel()}
			</div>
		</div>
	);
}