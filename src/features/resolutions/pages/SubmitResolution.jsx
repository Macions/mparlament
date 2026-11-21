// src/features/resolutions/pages/SubmitResolution.jsx
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./SubmitResolution.module.css";
import SuccessModal from "../../../components/SuccessModal";

function parseLineBack(raw) {
	const match = raw.match(
		/^(\s*)(\d+\.|\d+\)|[a-z]\)|[a-z]\.|[IVXLCDM]+[.)]|–|•|§\s*\d+\.)\s+(.*)$/i,
	);
	if (match) {
		const indent = match[1].replace(/\t/g, "  ").length;
		const level = Math.floor(indent / 2) + 1;
		return { marker: match[2], text: match[3], level, type: "list-item" };
	}
	return { marker: null, text: raw, level: 1, type: "paragraph" };
}

function estimateSeconds(file) {
	if (!file) return { min: 0, max: 0, text: "" };
	const upload = Math.ceil(file.size / 50000);
	const aiMin = 5;
	const aiMax = 15;
	const min = upload + aiMin;
	const max = upload + aiMax;
	return { min, max, text: `${min}–${max} s` };
}

function getToken() {
	const raw = localStorage.getItem("token");
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed?.token ?? raw;
	} catch {
		return raw;
	}
}

function isExcludedClub(name) {
	const normalized = (name || "").trim().replace(/\s+/g, " ").toLowerCase();
	return normalized === "zespół organizacyjny";
}

function extractClubsFromList(list) {
	if (!Array.isArray(list)) return [];
	const names = list
		.map((item) => {
			if (typeof item === "string") return item.trim();
			return (
				item?.name ||
				item?.club ||
				item?.clubName ||
				item?.party ||
				""
			).trim();
		})
		.filter((name) => Boolean(name) && !isExcludedClub(name));
	return [...new Set(names)].sort((a, b) => a.localeCompare(b, "pl"));
}
export default function SubmitResolution() {
	const navigate = useNavigate();
	const [file, setFile] = useState(null);
	const [fileName, setFileName] = useState("");
	const [parsed, setParsed] = useState(null);
	const [editedData, setEditedData] = useState({
		title: "",
		preamble: "",
		chapters: [],
	});
	const [analyzed, setAnalyzed] = useState(false);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const [showSuccess, setShowSuccess] = useState(false);
	const [isDragging, setIsDragging] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [uploadProgress, setUploadProgress] = useState(0);
	const [aiElapsed, setAiElapsed] = useState(0);
	const [aiProgress, setAiProgress] = useState(0);
	const [sessions, setSessions] = useState([]);
	const [selectedSessionId, setSelectedSessionId] = useState("");
	const [needsVerification, setNeedsVerification] = useState(false);

	// Uchwała osobista ("personal") czy klubowa ("club")
	const [resolutionKind, setResolutionKind] = useState("personal");
	const [clubs, setClubs] = useState([]);
	const [selectedClub, setSelectedClub] = useState("");
	const [clubsLoading, setClubsLoading] = useState(false);
	const [userClub, setUserClub] = useState("");

	const estimated = useMemo(() => estimateSeconds(file), [file]);

	useEffect(() => {
		async function fetchInitialData() {
			const token = getToken();
			const headers = token ? { Authorization: `Bearer ${token}` } : {};

			try {
				const res = await fetch("/api/sessions", { headers });
				if (!res.ok) throw new Error("Nie udało się pobrać posiedzeń");
				const data = await res.json();
				setSessions(Array.isArray(data) ? data : (data.sessions ?? []));
			} catch (err) {
				console.error("Błąd pobierania sesji:", err);
			}

			try {
				const meRes = await fetch("/api/auth/me", { headers });
				if (meRes.ok) {
					const meData = await meRes.json();
					const detectedClub = (meData?.club || meData?.party || "").trim();
					setUserClub(detectedClub);
				}
			} catch (err) {
				console.error("Błąd pobierania danych użytkownika:", err);
			}
		}
		fetchInitialData();
	}, []);

	useEffect(() => {
		if (resolutionKind !== "club") return;

		let cancelled = false;
		async function loadClubs() {
			setClubsLoading(true);
			const token = getToken();
			const headers = token ? { Authorization: `Bearer ${token}` } : {};

			try {
				let found = [];
				const clubsRes = await fetch("/api/clubs", { headers });
				if (clubsRes.ok) {
					const clubsData = await clubsRes.json();
					found = extractClubsFromList(
						Array.isArray(clubsData)
							? clubsData
							: (clubsData.clubs ?? clubsData.data ?? []),
					);
				}

				if (found.length === 0) {
					const parlRes = await fetch("/api/parliamentarians", { headers });
					if (parlRes.ok) {
						const parlData = await parlRes.json();
						found = extractClubsFromList(
							Array.isArray(parlData)
								? parlData
								: (parlData.parliamentarians ??
										parlData.users ??
										parlData.data ??
										[]),
						);
					}
				}

				if (userClub && !found.includes(userClub)) {
					found = [userClub, ...found];
				}

				if (!cancelled) {
					setClubs(found);
					setSelectedClub((prev) => {
						if (prev && found.includes(prev)) return prev;
						if (userClub && found.includes(userClub)) return userClub;
						return found[0] || "";
					});
				}
			} catch (err) {
				console.error("Błąd pobierania listy klubów:", err);
				if (!cancelled && userClub) {
					setClubs([userClub]);
					setSelectedClub((prev) => prev || userClub);
				}
			} finally {
				if (!cancelled) setClubsLoading(false);
			}
		}

		loadClubs();
		return () => {
			cancelled = true;
		};
	}, [resolutionKind, userClub]);

	useEffect(() => {
		if (!loading) {
			setAiElapsed(0);
			setAiProgress(0);
			return;
		}
		const interval = setInterval(() => {
			setAiElapsed((s) => s + 1);
			setAiProgress((prev) => {
				if (uploadProgress < 100) return 0;
				const max = estimated.max || 30;
				const step = 45 / max;
				return Math.min(prev + step, 45);
			});
		}, 1000);
		return () => clearInterval(interval);
	}, [loading, uploadProgress, estimated.max]);

	const acceptFile = (f) => {
		if (!f) return;
		const ext = f.name.split(".").pop()?.toLowerCase();
		if (ext !== "pdf") {
			setError("Proszę wybrać plik .pdf");
			return;
		}
		setFile(f);
		setFileName(f.name);
		setError("");
		setParsed(null);
		setEditedData((prev) => ({
			title: prev?.title || "",
			preamble: prev?.preamble || "",
			chapters: [],
		}));
		setAnalyzed(false);
		setNeedsVerification(false);
		setUploadProgress(0);
		setAiElapsed(0);
		setAiProgress(0);
	};

	const handleDrop = (e) => {
		e.preventDefault();
		setIsDragging(false);
		acceptFile(e.dataTransfer.files[0]);
	};

	const handleDragOver = (e) => {
		e.preventDefault();
		setIsDragging(true);
	};

	const handleDragLeave = (e) => {
		e.preventDefault();
		setIsDragging(false);
	};

	const handleFileChange = (e) => {
		acceptFile(e.target.files[0]);
	};

	const handleParse = async () => {
		if (!file) return;
		setLoading(true);
		setError("");
		setAiElapsed(0);
		setAiProgress(0);

		try {
			const token = getToken();
			const formData = new FormData();
			formData.append("file", file);

			const result = await new Promise((resolve, reject) => {
				const xhr = new XMLHttpRequest();
				xhr.upload.addEventListener("progress", (event) => {
					if (event.lengthComputable) {
						setUploadProgress((event.loaded / event.total) * 100);
					}
				});
				xhr.open("POST", "/api/resolutions/parse");
				if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
				xhr.onload = () => {
					if (xhr.status >= 200 && xhr.status < 300) {
						try {
							resolve(JSON.parse(xhr.responseText));
						} catch {
							reject(new Error("Nieprawidłowa odpowiedź serwera"));
						}
					} else {
						let message = `Błąd ${xhr.status}`;
						try {
							message = JSON.parse(xhr.responseText).message || message;
						} catch {}
						reject(new Error(message));
					}
				};
				xhr.onerror = () => reject(new Error("Błąd połączenia z serwerem"));
				xhr.send(formData);
			});

			setUploadProgress(100);
			setAiProgress(45);
			setParsed(result);

			const isRaw = result.source === "raw";
			setNeedsVerification(isRaw);

			setEditedData((prev) => {
				const userTitle = prev?.title?.trim();
				const userPreamble = prev?.preamble?.trim();
				return {
					...result,
					title: userTitle || result.title || "",
					preamble: userPreamble || result.preamble || "",
					chapters: Array.isArray(result.chapters) ? result.chapters : [],
				};
			});

			setAnalyzed(true);

			if (isRaw && result.rawText) {
				setError(
					"Parser nie rozpoznał struktury. Uchwała zostanie zapisana ze statusem weryfikacja — popraw ją ręcznie w edytorze.",
				);
			}
		} catch (err) {
			setError("Błąd analizy: " + err.message);
		} finally {
			setLoading(false);
		}
	};

	const updateField = (path, value) => {
		setEditedData((prev) => {
			const newData = structuredClone(
				prev ?? { title: "", preamble: "", chapters: [] },
			);
			let target = newData;
			for (let i = 0; i < path.length - 1; i++) {
				if (target[path[i]] == null) target[path[i]] = {};
				target = target[path[i]];
			}
			target[path[path.length - 1]] = value;
			return newData;
		});
	};

	const addChapter = () => {
		setEditedData((prev) => {
			const newData = structuredClone(prev);
			if (!newData.chapters) newData.chapters = [];
			newData.chapters.push({
				id: Date.now(),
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
			if (!newData.chapters[chIndex].articles) {
				newData.chapters[chIndex].articles = [];
			}
			newData.chapters[chIndex].articles.push({
				id: Date.now(),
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

	const handleSubmit = async () => {
		if (!editedData || submitting) return;
		if (!file) return setError("Nie wybrano pliku");
		if (!selectedSessionId || selectedSessionId === "all")
			return setError("Wybierz posiedzenie");
		if (resolutionKind === "club" && !selectedClub)
			return setError("Wybierz klub dla uchwały klubowej");

		setSubmitting(true);
		setError("");
		setUploadProgress(0);

		try {
			const token = getToken();
			const userRes = await fetch("/api/auth/me", {
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			});
			if (!userRes.ok) throw new Error("Nie można pobrać danych użytkownika");
			const userData = await userRes.json();

			const isClub = resolutionKind === "club";
			const resolvedParty = isClub
				? selectedClub
				: userData.club || userData.party || "Niezrzeszony";

			const formData = new FormData();
			formData.append("file", file);

			const bill = {
				...editedData,
				fileName,
				author: userData.name,
				authorId: userData.id,
				type: resolutionKind,
				isClubResolution: isClub,
				club: isClub ? selectedClub : null,
				party: resolvedParty,
				sessionId:
					selectedSessionId !== "all" ? Number(selectedSessionId) : null,
				source: parsed?.source || "regex",
			};
			formData.append("data", JSON.stringify(bill));

			const response = await new Promise((resolve, reject) => {
				const xhr = new XMLHttpRequest();
				xhr.upload.addEventListener("progress", (event) => {
					if (event.lengthComputable) {
						setUploadProgress((event.loaded / event.total) * 100);
					}
				});
				xhr.open("POST", "/api/resolutions");
				if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
				xhr.onload = () => {
					if (xhr.status >= 200 && xhr.status < 300) {
						let data = {};
						try {
							data = JSON.parse(xhr.responseText);
						} catch {}
						resolve({ ok: true, status: xhr.status, data });
					} else {
						let message = `Błąd ${xhr.status}`;
						try {
							message = JSON.parse(xhr.responseText).message || message;
						} catch {}
						reject(new Error(message));
					}
				};
				xhr.onerror = () => reject(new Error("Błąd połączenia z serwerem"));
				xhr.send(formData);
			});

			if (!response.ok) {
				throw new Error(response.message || "Nie udało się złożyć uchwały");
			}

			setUploadProgress(100);
			setShowSuccess(true);
		} catch (err) {
			setError(err.message);
			setSubmitting(false);
			setUploadProgress(0);
		}
	};

	const disabled =
		!selectedSessionId || (resolutionKind === "club" && !selectedClub);

	const progressPercent = loading
		? uploadProgress < 100
			? uploadProgress * 0.5
			: 50 + aiProgress
		: submitting
			? uploadProgress
			: 0;

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>Parlament Młodych RP</p>
					<h1 className={styles.title}>Złóż uchwałę</h1>
				</div>
				<p className={styles.subtitle}>
					Wgraj plik PDF – parser podzieli treść na rozdziały, artykuły i
					punkty.
				</p>
			</header>

			<div className={styles.sessionRow}>
				<label htmlFor="session-select" className={styles.sessionLabel}>
					Posiedzenie
				</label>
				<select
					id="session-select"
					value={selectedSessionId}
					onChange={(e) => setSelectedSessionId(e.target.value)}
					className={styles.select}
				>
					<option value="">Wybierz posiedzenie</option>
					{sessions.map((s) => (
						<option key={s.id} value={s.id}>
							{s.name}
							{s.date ? ` — ${s.date}` : ""}
						</option>
					))}
				</select>
			</div>

			<div className={styles.kindRow}>
				<span className={styles.sessionLabel}>Rodzaj uchwały</span>
				<div
					className={styles.kindSwitch}
					role="group"
					aria-label="Rodzaj uchwały"
				>
					<button
						type="button"
						className={`${styles.kindBtn} ${resolutionKind === "personal" ? styles.kindBtnActive : ""}`}
						onClick={() => {
							setResolutionKind("personal");
							setError("");
						}}
					>
						Osobista / prywatna
					</button>
					<button
						type="button"
						className={`${styles.kindBtn} ${resolutionKind === "club" ? styles.kindBtnActive : ""}`}
						onClick={() => {
							setResolutionKind("club");
							setError("");
						}}
					>
						Klubowa
					</button>
				</div>

				{resolutionKind === "club" && (
					<div className={styles.clubSelectWrap}>
						<label htmlFor="club-select" className={styles.sessionLabel}>
							Klub
						</label>
						<select
							id="club-select"
							value={selectedClub}
							onChange={(e) => setSelectedClub(e.target.value)}
							className={styles.select}
							disabled={clubsLoading}
						>
							<option value="">
								{clubsLoading ? "Ładowanie klubów…" : "Wybierz klub"}
							</option>
							{clubs
								.filter(
									(clubName) =>
										clubName.trim().toLowerCase() !== "zespół organizacyjny",
								)
								.map((clubName) => (
									<option key={clubName} value={clubName}>
										{clubName}
									</option>
								))}
						</select>
					</div>
				)}
			</div>

			<form className={styles.form} onSubmit={(e) => e.preventDefault()}>
				<div className={styles.field}>
					<label className={styles.label} htmlFor="resolution-title">
						Nazwa uchwały
					</label>
					<textarea
						id="resolution-title"
						className={styles.textarea}
						value={editedData?.title || ""}
						onChange={(e) => updateField(["title"], e.target.value)}
						placeholder="Wpisz nazwę uchwały…"
						disabled={disabled}
						rows={3}
					/>
				</div>

				{editedData?.preamble && (
					<div className={styles.field}>
						<label className={styles.label} htmlFor="resolution-preamble">
							Preambuła
						</label>
						<textarea
							id="resolution-preamble"
							className={styles.textarea}
							value={editedData.preamble}
							onChange={(e) => updateField(["preamble"], e.target.value)}
							placeholder="Preambuła uchwały…"
							disabled={disabled}
							rows={6}
						/>
					</div>
				)}

				<div className={styles.field}>
					<span className={styles.label}>Plik PDF</span>
					<label
						className={`${styles.drop} ${fileName ? styles.dropActive : ""} ${
							isDragging ? styles.dropDragging : ""
						} ${disabled ? styles.dropDisabled : ""}`}
						onDragOver={handleDragOver}
						onDragLeave={handleDragLeave}
						onDrop={handleDrop}
					>
						<input
							type="file"
							accept=".pdf"
							hidden
							onChange={handleFileChange}
							disabled={disabled || loading}
						/>
						<span className={styles.dropTitle}>
							{fileName ? "Zmień plik" : "Wybierz plik"}
						</span>
						<span className={styles.dropHint}>
							{fileName ? fileName : "Kliknij lub przeciągnij plik .pdf"}
						</span>
					</label>

					{file && (
						<p className={styles.fileMeta}>
							{file.name} · {(file.size / 1024).toFixed(1)} KB
							{estimated.text && ` · szacowany czas: ~${estimated.text}`}
						</p>
					)}
				</div>

				{error && <div className={styles.error}>{error}</div>}

				{needsVerification && (
					<div
						className={styles.error}
						style={{
							background: "#fff3cd",
							color: "#856404",
							border: "1px solid #ffeeba",
						}}
					>
						⚠️ Parser nie rozpoznał struktury. Uchwała zostanie zapisana ze
						statusem weryfikacja — popraw ją ręcznie w edytorze poniżej.
					</div>
				)}

				<button
					type="button"
					onClick={handleParse}
					disabled={!file || loading || disabled}
					className={`${styles.btn} ${styles.btnOutline}`}
				>
					{loading
						? `Analizowanie… (${aiElapsed}s / ~${estimated.text})`
						: analyzed
							? "✓ Przeanalizowano – możesz edytować"
							: "Analizuj uchwałę"}
				</button>

				{(loading || submitting) && (
					<div className={styles.progress}>
						<div className={styles.progressTrack}>
							<div
								className={styles.progressFill}
								style={{ width: `${Math.min(progressPercent, 100)}%` }}
							/>
						</div>
						<span className={styles.progressText}>
							{loading
								? uploadProgress < 100
									? `Wysyłanie pliku: ${Math.round(uploadProgress)}%`
									: `Analizowanie… (${aiElapsed}s)`
								: submitting
									? `Wysyłanie uchwały: ${Math.round(uploadProgress)}%`
									: ""}
						</span>
					</div>
				)}

				{editedData?.chapters && editedData.chapters.length > 0 && (
					<section className={styles.editor}>
						<div className={styles.editorHead}>
							<h2 className={styles.editorTitle}>Edytuj treść uchwały</h2>
							<button
								type="button"
								onClick={addChapter}
								className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`}
							>
								+ Dodaj rozdział
							</button>
						</div>

						<div className={styles.chapters}>
							{editedData.chapters.map((chapter, chIndex) => (
								<article key={chapter.id} className={styles.chapter}>
									<header className={styles.chapterHead}>
										<div className={styles.chapterTitles}>
											<input
												type="text"
												className={styles.chapterTitle}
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
												className={styles.chapterSubtitle}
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
											className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
										>
											Usuń rozdział
										</button>
									</header>

									<div className={styles.articles}>
										{(chapter.articles || []).map((article, artIndex) => (
											<div key={article.id} className={styles.article}>
												<div className={styles.articleHead}>
													<input
														type="text"
														className={styles.articleNumber}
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
														className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
													>
														Usuń
													</button>
												</div>

												<div className={styles.articleLines}>
													{(
														article.contentLines || [
															{
																marker: null,
																text: "",
																level: 1,
																type: "paragraph",
															},
														]
													).map((line, lineIndex) => {
														const normalizedLine =
															typeof line === "string"
																? {
																		marker: null,
																		text: line,
																		level: 1,
																		type: "paragraph",
																	}
																: line;

														const indent = "  ".repeat(
															(normalizedLine.level || 1) - 1,
														);
														const displayValue = normalizedLine.marker
															? `${indent}${normalizedLine.marker} ${normalizedLine.text}`
															: `${indent}${normalizedLine.text || ""}`;

														return (
															<div
																key={lineIndex}
																className={styles.articleLine}
																data-level={normalizedLine.level || 1}
															>
																<textarea
																	className={styles.textarea}
																	value={displayValue}
																	onChange={(e) => {
																		const raw = e.target.value;
																		const parsedLine = parseLineBack(raw);
																		const newLines = structuredClone(
																			article.contentLines || [],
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
																			article.contentLines || [],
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
																	className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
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
																article.contentLines || [],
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
														className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`}
													>
														+ Dodaj linię
													</button>
												</div>
											</div>
										))}

										<button
											type="button"
											onClick={() => addArticle(chIndex)}
											className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`}
										>
											+ Dodaj artykuł
										</button>
									</div>
								</article>
							))}
						</div>
					</section>
				)}

				<button
					type="button"
					className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
					onClick={handleSubmit}
					disabled={disabled || submitting}
				>
					{submitting ? "Wysyłanie…" : "Złóż uchwałę"}
				</button>
			</form>

			{showSuccess && (
				<SuccessModal
					title="Złożono uchwałę"
					description="Uchwała została pomyślnie dodana"
					redirectTo="/uchwaly"
					seconds={3}
					onClose={() => {
						setShowSuccess(false);
						setSubmitting(false);
					}}
				/>
			)}
		</div>
	);
}
