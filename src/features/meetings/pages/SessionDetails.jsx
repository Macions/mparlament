import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import styles from "./SessionDetails.module.css";
import BackButton from "../../../components/PageBack";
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
} from "lucide-react";

const PAGE_SIZE = 15;

const getCurrentTime = () => {
	const now = new Date();
	return now.toLocaleTimeString("pl-PL", {
		hour: "2-digit",
		minute: "2-digit",
	});
};

const parseTimeToMinutes = (timeStr) => {
	if (!timeStr || timeStr.includes("Przerwa") || timeStr.includes("Nowy"))
		return Infinity;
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

	// Główna zakładka widoku: "overview" | "speakers" | "schedule"
	const [sectionTab, setSectionTab] = useState("overview");
	const [speakerStatusFilter, setSpeakerStatusFilter] = useState("all");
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

	useEffect(() => {
		setVisibleLimit(PAGE_SIZE);
	}, [speakerSearch, speakerStatusFilter, sectionTab]);

	const getAuthHeaders = useCallback((includeJson = false) => {
		const currentToken = localStorage.getItem("token");
		const headers = {};
		if (currentToken) headers.Authorization = `Bearer ${currentToken}`;
		if (includeJson) headers["Content-Type"] = "application/json";
		return headers;
	}, []);

	const applySessionData = (sessionData) => {
		setDisplaySpeaker(sessionData.currentSpeaker ?? null);
		setDisplayPoint(sessionData.currentPoint ?? null);
		setSchedule(sessionData.schedule ?? []);
		setTitle(sessionData.title ?? "");
		setDate(sessionData.date ?? "");
		if (sessionData.zoContent) setZoContent(sessionData.zoContent);
		if (sessionData.sessionMode) setSessionMode(sessionData.sessionMode);
		if (
			Array.isArray(sessionData.speakers) &&
			sessionData.speakers.length > 0
		) {
			setPlannedSpeakers(sessionData.speakers);
		}
	};

	const updateSession = useCallback(
		async (updatedData) => {
			isLocalUpdate.current = true;
			if (resetLocalUpdateTimer.current) {
				clearTimeout(resetLocalUpdateTimer.current);
			}

			// Optymistyczna aktualizacja lokalnego obiektu sesji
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

				// Jeśli endpoint PUT zwraca 404, nie straszymy błędem, gdy mamy socket
				if (lastStatus === 404 && socket && isConnected) {
					socket.emit("sessionUpdated", updatedData);
				}
			} catch (err) {
				setError(err.message);
			} finally {
				resetLocalUpdateTimer.current = setTimeout(() => {
					isLocalUpdate.current = false;
				}, 0);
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
		[sessionMode],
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
			setPointChanging(true);
			setTimeout(() => {
				setSchedule(newSchedule);
				const pointChanged = syncDisplayPointWithSchedule(
					newSchedule,
					displayPoint,
				);
				if (!pointChanged) setPointChanging(false);
			}, 200);
		};

		const handleSpeakerUpdate = (newSpeaker) => {
			setSpeakerChanging(true);
			setTimeout(() => {
				setDisplaySpeaker(newSpeaker);
				setSpeakerChanging(false);
			}, 200);
		};

		const handleSpeakersUpdate = (newSpeakers) => {
			setPlannedSpeakers(newSpeakers);
		};

		const handleSessionModeUpdate = (newMode) => {
			setSessionMode(newMode);
			if (newMode === "break") setDisplaySpeaker(null);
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
		updateSession({ schedule: newSchedule });
		setDisplayPoint(null);
		setIsPointDisabled(true);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Wyłączono wyświetlanie aktualnego punktu.");
	};

	const restoreCurrentPoint = () => {
		if (!scheduleBackup) return;
		const restoredSchedule = scheduleBackup.map((item, index) =>
			index === activeIndexBackup ? { ...item, status: "active" } : item,
		);
		setSchedule(restoredSchedule);
		updateSession({ schedule: restoredSchedule });
		setScheduleBackup(null);
		setActiveIndexBackup(null);
		setIsPointDisabled(false);
		if (session) setDisplayPoint(session.currentPoint);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Przywrócono wyświetlanie aktualnego punktu.");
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

	const goToPreviousSpeaker = () => {
		if (currentSpeakerIndex <= 0) return;
		const prevIndex = currentSpeakerIndex - 1;
		const prevSpeaker = plannedSpeakers[prevIndex];
		if (!prevSpeaker) return;
		const updated = plannedSpeakers.map((s, i) => {
			if (i === currentSpeakerIndex && s.status === "active") {
				return { ...s, status: "waiting" };
			}
			if (i === prevIndex) return { ...s, status: "active" };
			return s;
		});
		setPlannedSpeakers(updated);
		setDisplaySpeaker(prevSpeaker);
		setCurrentSpeakerIndex(prevIndex);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		updateSession({ currentSpeaker: prevSpeaker, speakers: updated });
	};

	const goToNextSpeaker = () => {
		if (currentSpeakerIndex >= plannedSpeakers.length - 1) return;
		const nextIndex = currentSpeakerIndex + 1;
		const nextSpeaker = plannedSpeakers[nextIndex];
		if (!nextSpeaker) return;
		const updated = plannedSpeakers.map((s, i) => {
			if (i === currentSpeakerIndex && s.status === "active") {
				return { ...s, status: "done" };
			}
			if (i === nextIndex) return { ...s, status: "active" };
			return s;
		});
		setPlannedSpeakers(updated);
		setDisplaySpeaker(nextSpeaker);
		setCurrentSpeakerIndex(nextIndex);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		updateSession({ currentSpeaker: nextSpeaker, speakers: updated });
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
		updateSession({ currentSpeaker: nextActive || null, speakers: updated });
	};

	const markSpeakerActive = (index) => {
		const updated = plannedSpeakers.map((s, i) => {
			if (i === index) return { ...s, status: "active" };
			if (s.status === "active") return { ...s, status: "done" };
			return s;
		});
		setPlannedSpeakers(updated);
		setCurrentSpeakerIndex(index);
		setDisplaySpeaker(plannedSpeakers[index]);
		updateSession({
			currentSpeaker: plannedSpeakers[index],
			speakers: updated,
		});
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
				updateSession({
					currentSpeaker: { ...displaySpeaker, [field]: value },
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
		if (sessionMode !== "normal") return;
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
	}, [schedule, sessionMode]);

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

				if (
					(!Array.isArray(sessionData.speakers) ||
						sessionData.speakers.length === 0) &&
					Array.isArray(speakersData) &&
					speakersData.length > 0
				) {
					const history = speakersData.map((s, index) => ({
						name: s.name,
						club: s.club || "",
						role: s.role || "Parlamentarzysta",
						time: getCurrentTime(),
						status: index === 0 ? "active" : "waiting",
					}));
					setPlannedSpeakers(history);
					setCurrentSpeakerIndex(0);
					setDisplaySpeaker(history[0]);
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
	}, [getAuthHeaders]);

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
		const newPlannedSpeakers = [...updated, newSpeaker];
		setPlannedSpeakers(newPlannedSpeakers);
		setCurrentSpeakerIndex(plannedSpeakers.length);
		setDisplaySpeaker(newSpeaker);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setSessionMode("normal");
		setDraftSpeakerName("");
		setShowSuggestions(false);
		setNotice(`Wybrano mówcę: ${trimmed}.`);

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
		setDisplaySpeaker(null);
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
		setDisplaySpeaker(session?.currentSpeaker ?? null);
		setDisplayPoint(session?.currentPoint ?? null);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Anulowano przerwę i przywrócono harmonogram.");
		updateSession({
			schedule: restoredSchedule,
			sessionMode: "normal",
			currentSpeaker: session?.currentSpeaker || null,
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
		};
		setDisplaySpeaker(zoSpeaker);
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
		setDisplaySpeaker(session?.currentSpeaker ?? null);
		setDisplayPoint(session?.currentPoint ?? null);
		setSpeakerChanging(true);
		setTimeout(() => setSpeakerChanging(false), 400);
		setPointChanging(true);
		setTimeout(() => setPointChanging(false), 400);
		setNotice("Zakończono tryb Zespołu Organizacyjnego.");
		updateSession({
			schedule: scheduleBackup,
			sessionMode: "normal",
			currentSpeaker: session?.currentSpeaker || null,
		});
	};

	const addScheduleItem = (itemTime, itemTitle) => {
		if (!itemTitle.trim()) return;
		const newItem = {
			time: itemTime || "Nowy",
			title: itemTitle.trim(),
			status: "waiting",
		};
		let newSchedule;
		if (!itemTime || itemTime === "Nowy") {
			newSchedule = [...schedule, newItem];
		} else {
			const newMinutes = parseTimeToMinutes(itemTime);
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
		setNotice("Dodano punkt do harmonogramu.");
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

	const filteredPlannedSpeakers = useMemo(() => {
		const q = speakerSearch.trim().toLowerCase();
		return plannedSpeakers
			.map((s, originalIndex) => ({ ...s, originalIndex }))
			.filter((s) => {
				const matchesStatus =
					speakerStatusFilter === "all" || s.status === speakerStatusFilter;
				if (!matchesStatus) return false;
				if (!q) return true;
				return `${s.name ?? ""} ${s.role ?? ""} ${s.club ?? ""}`
					.toLowerCase()
					.includes(q);
			});
	}, [plannedSpeakers, speakerSearch, speakerStatusFilter]);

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
							Zatwierdź
						</button>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnGhost}`}
							onClick={cancelBreak}
						>
							Anuluj przerwę
						</button>
					</div>
				</div>
			);
		}

		if (sessionMode === "zo") {
			return (
				<div className={styles.modeBar}>
					<div className={styles.field}>
						<span className={styles.fieldLabel}>Treść trybu ZO</span>
						{isEditingZO ? (
							<input
								type="text"
								value={zoContent}
								onChange={(e) => setZoContent(e.target.value)}
								onBlur={saveZOContent}
								onKeyDown={(e) => {
									if (e.key === "Enter") saveZOContent();
								}}
								className={styles.input}
								autoFocus
							/>
						) : (
							<button
								type="button"
								className={`${styles.btn} ${styles.btnGhost}`}
								onClick={() => setIsEditingZO(true)}
							>
								<Pencil size={14} />
								<span>{zoContent}</span>
							</button>
						)}
					</div>
					<div className={styles.itemActions}>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnGhost}`}
							onClick={cancelZO}
						>
							Zakończ ZO
						</button>
					</div>
				</div>
			);
		}

		return (
			<div className={styles.itemActions}>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnGhost}`}
					onClick={startBreak}
				>
					Przerwa
				</button>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnGhost}`}
					onClick={setOrganizationalTeam}
				>
					Tryb ZO
				</button>
				{displayPoint && !isPointDisabled ? (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnGhost}`}
						onClick={disableCurrentPoint}
					>
						Ukryj punkt
					</button>
				) : (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnPrimary}`}
						onClick={restoreCurrentPoint}
					>
						Przywróć punkt
					</button>
				)}
			</div>
		);
	};

	if (loading) {
		return (
			<div className={styles.page}>
				<p className={styles.muted}>Ładowanie szczegółów posiedzenia…</p>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>
						{isConnected ? "Połączono na żywo" : "Tryb offline"}
						{date ? ` · ${date}` : ""}
					</p>
					<h1 className={styles.title}>{title || "Szczegóły posiedzenia"}</h1>
				</div>

				<div className={styles.topbarSide}>
					<p className={styles.subtitle}>
						{scheduleCountLabel} · {remainingSpeakersCount} z{" "}
						{plannedSpeakers.length} mówców
					</p>
					<StatusPill
						label={sessionModeBadge.label}
						tone={sessionModeBadge.tone}
					/>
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

			{/* Zakładki sekcji – żeby strona nie była jednym długim ciągiem */}
			<nav className={styles.statusTabs} aria-label="Sekcje posiedzenia">
				<button
					type="button"
					className={`${styles.statusTab} ${
						sectionTab === "overview" ? styles.statusTabActive : ""
					}`}
					onClick={() => setSectionTab("overview")}
				>
					<span>Na żywo</span>
				</button>
				<button
					type="button"
					className={`${styles.statusTab} ${
						sectionTab === "speakers" ? styles.statusTabActive : ""
					}`}
					onClick={() => setSectionTab("speakers")}
				>
					<span>Planowani mówcy</span>
					<span className={styles.statusTabCount}>
						{plannedSpeakers.length}
					</span>
				</button>
				<button
					type="button"
					className={`${styles.statusTab} ${
						sectionTab === "schedule" ? styles.statusTabActive : ""
					}`}
					onClick={() => setSectionTab("schedule")}
				>
					<span>Harmonogram</span>
					<span className={styles.statusTabCount}>{schedule.length}</span>
				</button>
			</nav>

			{/* ZAKŁADKA 1: NA ŻYWO (podgląd + szybkie sterowanie + skrót kolejki i punktu) */}
			{sectionTab === "overview" && (
				<section className={styles.section}>
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionTitle}>Stan bieżący</h2>
						{adminMode && isAuthorized && renderModeControls()}
					</div>

					<div className={styles.liveGrid}>
						<div
							className={`${styles.liveCard} ${
								speakerChanging ? styles["liveCard--changing"] : ""
							}`}
						>
							<div className={styles.itemMeta}>
								<span className={styles.itemCategory}>Aktualnie mówi</span>
								{showSpeaker?.time && (
									<span className={styles.itemMetaPart}>
										Od {showSpeaker.time}
									</span>
								)}
							</div>
							<h3 className={styles.itemTitle}>
								{showSpeaker ? showSpeaker.name : "Brak aktywnego mówcy"}
							</h3>
							<p className={styles.itemDesc}>
								{[showSpeaker?.club, showSpeaker?.role]
									.filter(Boolean)
									.join(" · ") || "—"}
							</p>
							{adminMode && isAuthorized && (
								<div className={styles.scheduleRow}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnGhost}`}
										onClick={goToPreviousSpeaker}
										disabled={currentSpeakerIndex <= 0}
									>
										<ChevronLeft size={15} />
										<span>Poprzedni</span>
									</button>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										onClick={goToNextSpeaker}
										disabled={currentSpeakerIndex >= plannedSpeakers.length - 1}
									>
										<span>Następny</span>
										<ChevronRight size={15} />
									</button>
								</div>
							)}
						</div>

						<div
							className={`${styles.liveCard} ${
								pointChanging ? styles["liveCard--changing"] : ""
							}`}
						>
							<div className={styles.itemMeta}>
								<span className={styles.itemCategory}>Punkt obrad</span>
								{displayPoint?.number && (
									<span className={styles.itemMetaPart}>
										#{displayPoint.number}
									</span>
								)}
								{displayPoint?.type && (
									<span className={styles.itemMetaPart}>
										{displayPoint.type}
									</span>
								)}
							</div>
							<h3 className={styles.itemTitle}>
								{displayPoint?.title ||
									activeScheduleItem?.title ||
									"Punkt ukryty lub nieustawiony"}
							</h3>
							<p className={styles.itemDesc}>
								{activeScheduleItem?.time
									? `Godz. ${activeScheduleItem.time}`
									: "Zarządzaj punktami w zakładce Harmonogram"}
							</p>
							{adminMode && isAuthorized && sessionMode !== "zo" && (
								<div className={styles.scheduleRow}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnGhost}`}
										onClick={prevItem}
										disabled={activeScheduleIndex <= 0}
									>
										<ChevronLeft size={15} />
										<span>Poprzedni punkt</span>
									</button>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										onClick={nextItem}
										disabled={
											activeScheduleIndex === -1 ||
											activeScheduleIndex >= schedule.length - 1
										}
									>
										<span>Następny punkt</span>
										<ChevronRight size={15} />
									</button>
								</div>
							)}
						</div>
					</div>

					{adminMode && isAuthorized && (
						<div className={styles.controls}>
							<div className={styles.controlsRow}>
								<div className={`${styles.field} ${styles.autocompleteWrap}`}>
									<span className={styles.fieldLabel}>Wybierz mówcę</span>
									<input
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
										onKeyDown={(e) => {
											if (e.key === "Enter") {
												e.preventDefault();
												selectSpeaker(draftSpeakerName);
											}
										}}
										placeholder="Wpisz imię i nazwisko…"
										className={styles.input}
									/>
									{showSuggestions && autocompleteSpeakers.length > 0 && (
										<ul className={styles.suggestions}>
											{autocompleteSpeakers.slice(0, 8).map((name) => (
												<li key={name}>
													<button
														type="button"
														className={styles.suggestionBtn}
														onMouseDown={(e) => {
															e.preventDefault();
															selectSpeaker(name);
														}}
													>
														<span>{name}</span>
														<span className={styles.subtitle}>
															{allSpeakers[name]?.club ||
																allSpeakers[name]?.role}
														</span>
													</button>
												</li>
											))}
										</ul>
									)}
								</div>

								<button
									type="button"
									className={`${styles.btn} ${styles.btnPrimary}`}
									onClick={() => selectSpeaker(draftSpeakerName)}
								>
									Ustaw mówcę
								</button>

								<button
									type="button"
									className={`${styles.btn} ${styles.btnGhost}`}
									onClick={() => setSectionTab("speakers")}
								>
									Cała kolejka ({plannedSpeakers.length})
								</button>
							</div>

							<form onSubmit={addCustomSpeaker} className={styles.controlsRow}>
								<label className={styles.field}>
									<span className={styles.fieldLabel}>Nowy mówca</span>
									<input
										type="text"
										value={newSpeakerName}
										onChange={(e) => setNewSpeakerName(e.target.value)}
										placeholder="Imię i nazwisko"
										className={styles.input}
									/>
								</label>
								<label className={styles.field}>
									<span className={styles.fieldLabel}>Klub / koło</span>
									<input
										type="text"
										value={newSpeakerClub}
										onChange={(e) => setNewSpeakerClub(e.target.value)}
										placeholder="Opcjonalnie"
										className={styles.input}
									/>
								</label>
								<label className={styles.field}>
									<span className={styles.fieldLabel}>Funkcja</span>
									<input
										type="text"
										value={newSpeakerRole}
										onChange={(e) => setNewSpeakerRole(e.target.value)}
										className={styles.input}
									/>
								</label>
								<button
									type="submit"
									className={`${styles.btn} ${styles.btnGhost}`}
								>
									Dodaj i wybierz
								</button>
							</form>
						</div>
					)}
				</section>
			)}

			{/* ZAKŁADKA 2: PLANOWANI MÓWCY (zbite wiersze + wyszukiwarka + stronicowanie) */}
			{sectionTab === "speakers" && (
				<section className={styles.section}>
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionTitle}>Planowani mówcy</h2>
						<p className={styles.subtitle}>
							Pozostało {remainingSpeakersCount} z {plannedSpeakers.length}
						</p>
					</div>

					<div className={styles.controls}>
						<div className={styles.searchWrap}>
							<Search size={16} className={styles.searchIcon} />
							<input
								type="search"
								value={speakerSearch}
								onChange={(e) => setSpeakerSearch(e.target.value)}
								placeholder="Szukaj mówcy po nazwisku, klubie lub funkcji…"
								className={styles.search}
							/>
						</div>

						<div className={styles.controlsRow}>
							<label className={styles.field}>
								<span className={styles.fieldLabel}>Status wystąpienia</span>
								<select
									value={speakerStatusFilter}
									onChange={(e) => setSpeakerStatusFilter(e.target.value)}
									className={styles.select}
								>
									<option value="all">
										Wszyscy ({plannedSpeakers.length})
									</option>
									<option value="active">Mówi</option>
									<option value="waiting">Oczekuje</option>
									<option value="done">Wystąpił</option>
								</select>
							</label>
						</div>
					</div>

					{visibleSpeakers.length === 0 ? (
						<div className={styles.empty}>
							<h3 className={styles.emptyTitle}>Brak pasujących mówców</h3>
							<p className={styles.emptyText}>
								Zmień frazę wyszukiwania lub filtr statusu.
							</p>
						</div>
					) : (
						<>
							<ul className={styles.list}>
								{visibleSpeakers.map((speaker) => {
									const meta =
										SPEAKER_STATUS_META[speaker.status] ||
										SPEAKER_STATUS_META.waiting;
									const idx = speaker.originalIndex;

									return (
										<li
											key={`${speaker.name}-${idx}`}
											className={`${styles.item} ${styles.itemCompact} ${
												styles[`item--${meta.itemMod}`]
											}`}
										>
											<div className={styles.itemMain}>
												<div className={styles.compactLine}>
													<span className={styles.itemCategory}>
														#{idx + 1}
													</span>
													{speaker.time && (
														<span className={styles.itemMetaPart}>
															{speaker.time}
														</span>
													)}
													<strong className={styles.compactName}>
														{speaker.name}
													</strong>
													{speaker.club && (
														<span className={styles.itemMetaPart}>
															{speaker.club}
														</span>
													)}
													{speaker.role && (
														<span className={styles.itemMetaPart}>
															{speaker.role}
														</span>
													)}
												</div>

												{adminMode && isAuthorized && (
													<div className={styles.inlineEditRow}>
														<input
															type="text"
															value={speaker.club || ""}
															onChange={(e) =>
																editSpeaker(idx, "club", e.target.value)
															}
															placeholder="Klub"
															aria-label={`Klub dla ${speaker.name}`}
															className={styles.inputSm}
														/>
														<input
															type="text"
															value={speaker.role || ""}
															onChange={(e) =>
																editSpeaker(idx, "role", e.target.value)
															}
															placeholder="Funkcja"
															aria-label={`Funkcja dla ${speaker.name}`}
															className={styles.inputSm}
														/>
													</div>
												)}
											</div>

											<div className={styles.compactSide}>
												<StatusPill label={meta.label} tone={meta.tone} />

												{adminMode && isAuthorized && (
													<div className={styles.itemActions}>
														{speaker.status !== "active" && (
															<button
																type="button"
																className={`${styles.btn} ${styles.btnGhost}`}
																onClick={() => markSpeakerActive(idx)}
																title="Ustaw jako mówiącego"
															>
																<Check size={14} />
															</button>
														)}
														{speaker.status !== "done" && (
															<button
																type="button"
																className={`${styles.btn} ${styles.btnGhost}`}
																onClick={() => markSpeakerDone(idx)}
																title="Oznacz jako wystąpił"
															>
																<Minus size={14} />
															</button>
														)}
														<button
															type="button"
															className={`${styles.btn} ${styles.btnDanger}`}
															onClick={() => removeSpeaker(idx)}
															title="Usuń z listy"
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
								<div className={styles.loadMoreWrap}>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnGhost}`}
										onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
									>
										Pokaż kolejne (pozostało{" "}
										{filteredPlannedSpeakers.length - visibleLimit})
									</button>
									<button
										type="button"
										className={`${styles.btn} ${styles.btnPrimary}`}
										onClick={() =>
											setVisibleLimit(filteredPlannedSpeakers.length)
										}
									>
										Pokaż wszystkich ({filteredPlannedSpeakers.length})
									</button>
								</div>
							)}
						</>
					)}
				</section>
			)}

			{/* ZAKŁADKA 3: HARMONOGRAM */}
			{sectionTab === "schedule" && (
				<section className={styles.section}>
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionTitle}>Harmonogram posiedzenia</h2>
						<p className={styles.subtitle}>{scheduleCountLabel}</p>
					</div>

					<div className={styles.controlsRow}>
						<label className={styles.field}>
							<span className={styles.fieldLabel}>Status punktu</span>
							<select
								value={scheduleFilter}
								onChange={(e) => setScheduleFilter(e.target.value)}
								className={styles.select}
							>
								<option value="all">Wszystkie ({schedule.length})</option>
								<option value="active">Aktywny</option>
								<option value="waiting">Oczekujące</option>
								<option value="done">Zrealizowane</option>
								<option value="crossed">Wykreślone</option>
								<option value="disabled">Wyłączone</option>
							</select>
						</label>
					</div>

					{filteredSchedule.length === 0 ? (
						<div className={styles.empty}>
							<h3 className={styles.emptyTitle}>Brak punktów harmonogramu</h3>
							<p className={styles.emptyText}>
								Zmień wybrany filtr statusu lub dodaj nowy punkt obrad.
							</p>
						</div>
					) : (
						<ul className={styles.list}>
							{filteredSchedule.map((item) => {
								const meta =
									SCHEDULE_STATUS_META[item.status] ||
									SCHEDULE_STATUS_META.waiting;
								const idx = item.originalIndex;

								return (
									<li
										key={`${idx}-${item.title}`}
										className={`${styles.item} ${styles.itemCompact} ${
											styles[`item--${meta.itemMod}`]
										}`}
									>
										<div className={styles.itemMain}>
											<div className={styles.compactLine}>
												<span className={styles.itemCategory}>#{idx + 1}</span>
												<span className={styles.itemMetaPart}>
													{item.time || "—"}
												</span>
												<strong className={styles.compactName}>
													{item.title}
												</strong>
											</div>

											{adminMode && isAuthorized && (
												<div className={styles.inlineEditRow}>
													<input
														type="text"
														value={item.time || ""}
														onChange={(e) =>
															handleScheduleFieldChange(
																idx,
																"time",
																e.target.value,
															)
														}
														placeholder="Godz."
														aria-label={`Godzina punktu ${idx + 1}`}
														className={styles.inputTime}
													/>
													<input
														type="text"
														value={item.title || ""}
														onChange={(e) =>
															handleScheduleFieldChange(
																idx,
																"title",
																e.target.value,
															)
														}
														placeholder="Treść punktu"
														aria-label={`Treść punktu ${idx + 1}`}
														className={styles.inputGrow}
													/>
												</div>
											)}
										</div>

										<div className={styles.compactSide}>
											<StatusPill label={meta.label} tone={meta.tone} />

											{adminMode && isAuthorized && (
												<div className={styles.itemActions}>
													<button
														type="button"
														className={`${styles.btn} ${styles.btnGhost}`}
														onClick={() => setActiveItem(idx)}
														title="Ustaw jako aktywny"
													>
														<Check size={14} />
													</button>
													<button
														type="button"
														className={`${styles.btn} ${styles.btnGhost}`}
														onClick={() => moveScheduleItem(idx, -1)}
														disabled={idx === 0}
														title="Przesuń w górę"
													>
														<ArrowUp size={14} />
													</button>
													<button
														type="button"
														className={`${styles.btn} ${styles.btnGhost}`}
														onClick={() => moveScheduleItem(idx, 1)}
														disabled={idx === schedule.length - 1}
														title="Przesuń w dół"
													>
														<ArrowDown size={14} />
													</button>
													<button
														type="button"
														className={`${styles.btn} ${styles.btnGhost}`}
														onClick={() => toggleCrossItem(idx)}
														title="Wykreśl / przywróć"
													>
														<X size={14} />
													</button>
													<button
														type="button"
														className={`${styles.btn} ${styles.btnDanger}`}
														onClick={() => removeScheduleItem(idx)}
														title="Usuń punkt"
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

					{adminMode && isAuthorized && (
						<form
							className={styles.scheduleAddRow}
							onSubmit={(e) => {
								e.preventDefault();
								addScheduleItem(newPointTime, newPointTitle);
								setNewPointTime("");
								setNewPointTitle("");
							}}
						>
							<label className={styles.field}>
								<span className={styles.fieldLabel}>Godzina</span>
								<input
									type="text"
									value={newPointTime}
									onChange={(e) => setNewPointTime(e.target.value)}
									placeholder="np. 14:30"
									className={styles.inputTime}
								/>
							</label>
							<label className={`${styles.field} ${styles.fieldGrow}`}>
								<span className={styles.fieldLabel}>Nowy punkt obrad</span>
								<input
									type="text"
									value={newPointTitle}
									onChange={(e) => setNewPointTitle(e.target.value)}
									placeholder="Wpisz treść punktu harmonogramu…"
									className={styles.input}
								/>
							</label>
							<button
								type="submit"
								className={`${styles.btn} ${styles.btnPrimary}`}
							>
								Dodaj punkt
							</button>
						</form>
					)}
				</section>
			)}
		</div>
	);
}
