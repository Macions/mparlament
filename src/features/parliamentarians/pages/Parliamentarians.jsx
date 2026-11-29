import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import styles from "./Parliamentarians.module.css";

function extractToken(val) {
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
}

function decodeJwtPayload(token) {
	if (!token || typeof token !== "string") return null;
	const parts = token.split(".");
	if (parts.length < 2) return null;
	try {
		const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
		const padded = base64.padEnd(
			base64.length + ((4 - (base64.length % 4)) % 4),
			"=",
		);
		return JSON.parse(atob(padded));
	} catch {
		return null;
	}
}

export default function Parliamentarians() {
	const [data, setData] = useState({
		totalParliamentarians: 0,
		totalOrganizing: 0,
		organizingTeam: [],
		clubs: [],
	});
	const [activeTab, setActiveTab] = useState("ALL"); // "ALL" | "CLUBS" | "ORGANIZING"
	const [selectedClub, setSelectedClub] = useState("ALL");
	const [searchQuery, setSearchQuery] = useState("");
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [isAdmin, setIsAdmin] = useState(false);

	// Formularz dodawania klubu
	const [newClub, setNewClub] = useState({
		name: "",
		type: "",
		color: "#2563eb",
	});
	const [creatingClub, setCreatingClub] = useState(false);

	// Edycja wybranej osoby / przypisania
	const [editingPerson, setEditingPerson] = useState(null);
	const [editForm, setEditForm] = useState({
		name: "",
		club: "",
		role: "member",
		isOrganizing: false,
		functionsText: "",
		commissionsText: "",
	});
	const [savingEdit, setSavingEdit] = useState(false);

	const authHeaders = useMemo(() => {
		const token =
			extractToken(localStorage.getItem("token")) ||
			extractToken(localStorage.getItem("accessToken")) ||
			extractToken(localStorage.getItem("user"));

		return {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		};
	}, []);

	const detectAdmin = useCallback(async () => {
		const token =
			extractToken(localStorage.getItem("token")) ||
			extractToken(localStorage.getItem("accessToken")) ||
			extractToken(localStorage.getItem("user"));

		const payload = decodeJwtPayload(token);
		const tokenRole = String(payload?.role || "").toLowerCase();
		if (["admin", "administrator", "marshal"].includes(tokenRole)) {
			setIsAdmin(true);
		}

		if (!token) return;
		try {
			const res = await fetch("/api/auth/me", { headers: authHeaders });
			if (res.ok) {
				const me = await res.json().catch(() => ({}));
				const userObj = me?.user ?? me;
				const role = String(userObj?.role || "").toLowerCase();
				const rolesList = Array.isArray(userObj?.roles)
					? userObj.roles.map((r) => String(r).toLowerCase())
					: [];
				setIsAdmin(
					["admin", "administrator", "marshal"].includes(role) ||
						rolesList.some((r) =>
							["admin", "administrator", "marshal"].includes(r),
						),
				);
			}
		} catch {
			// Pozostaw wartość z tokena, jeśli /api/auth/me nie odpowie
		}
	}, [authHeaders]);

	const loadData = useCallback(async () => {
		setLoading(true);
		setError("");
		try {
			const res = await fetch("/api/parliamentarians", {
				headers: authHeaders,
			});

			if (res.status === 401) {
				throw new Error(
					"Sesja wygasła lub brak autoryzacji (401). Zaloguj się ponownie.",
				);
			}
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(
					body.message || `Błąd pobierania parlamentarzystów (${res.status}).`,
				);
			}

			const payload = await res.json();
			setData({
				totalParliamentarians: payload.totalParliamentarians ?? 0,
				totalOrganizing: payload.totalOrganizing ?? 0,
				organizingTeam: Array.isArray(payload.organizingTeam)
					? payload.organizingTeam
					: [],
				clubs: Array.isArray(payload.clubs) ? payload.clubs : [],
			});
		} catch (err) {
			setError(err.message || "Nie udało się pobrać listy parlamentarzystów.");
		} finally {
			setLoading(false);
		}
	}, [authHeaders]);

	useEffect(() => {
		detectAdmin();
		loadData();
	}, [detectAdmin, loadData]);

	const handleCreateClub = async (e) => {
		e.preventDefault();
		const cleanName = newClub.name.trim();
		if (!cleanName) return;

		setCreatingClub(true);
		setError("");
		setNotice("");
		try {
			const res = await fetch("/api/clubs", {
				method: "POST",
				headers: authHeaders,
				body: JSON.stringify({
					name: cleanName,
					type: newClub.type.trim() || null,
					color: newClub.color || null,
				}),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(
					body.message || `Błąd dodawania klubu (${res.status}).`,
				);
			}
			setNewClub({ name: "", type: "", color: "#2563eb" });
			setNotice(`Dodano klub „${cleanName}”.`);
			await loadData();
		} catch (err) {
			setError(err.message || "Nie udało się dodać klubu.");
		} finally {
			setCreatingClub(false);
		}
	};

	const startEditingPerson = (person, fallbackClub = "") => {
		const isOrg = Boolean(
			person.isOrganizing ||
			String(person.club || "")
				.trim()
				.toLowerCase() === "zespół organizacyjny",
		);
		setEditingPerson(person);
		setEditForm({
			name: person.name || "",
			club: isOrg ? "Zespół Organizacyjny" : person.club || fallbackClub || "",
			role: person.role || "member",
			isOrganizing: isOrg,
			functionsText: Array.isArray(person.functions)
				? person.functions.join(", ")
				: "",
			commissionsText: Array.isArray(person.commissions)
				? person.commissions.join(", ")
				: "",
		});
		setError("");
		setNotice("");
	};

	const handleSavePersonEdit = async (e) => {
		e.preventDefault();
		if (!editingPerson) return;

		setSavingEdit(true);
		setError("");
		setNotice("");

		const functionsList = editForm.functionsText
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
		const commissionsList = editForm.commissionsText
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
		const targetClub = editForm.isOrganizing
			? "Zespół Organizacyjny"
			: editForm.club.trim() || null;

		try {
			const payload = {
				name: editForm.name.trim() || editingPerson.name,
				club: targetClub,
				role: editForm.role,
				isOrganizing: editForm.isOrganizing,
				functions: functionsList,
				commissions: commissionsList,
			};

			let res = await fetch(`/api/parliamentarians/${editingPerson.id}`, {
				method: "PATCH",
				headers: authHeaders,
				body: JSON.stringify(payload),
			});

			if (res.status === 404 || res.status === 405) {
				res = await fetch(`/api/users/${editingPerson.id}`, {
					method: "PATCH",
					headers: authHeaders,
					body: JSON.stringify(payload),
				});
			}

			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(body.message || `Błąd zapisu zmian (${res.status}).`);
			}

			setNotice(`Zapisano zmiany dla osoby: ${payload.name}.`);
			setEditingPerson(null);
			await loadData();
		} catch (err) {
			setError(err.message || "Nie udało się zapisać zmian osoby.");
		} finally {
			setSavingEdit(false);
		}
	};

	const matchesQuery = useCallback(
		(person) => {
			const q = searchQuery.trim().toLowerCase();
			if (!q) return true;

			const inName = String(person.name || "")
				.toLowerCase()
				.includes(q);
			const inClub = String(person.club || "")
				.toLowerCase()
				.includes(q);
			const inRole = String(person.role || "")
				.toLowerCase()
				.includes(q);
			const inFunctions = (person.functions || []).some((f) =>
				f.toLowerCase().includes(q),
			);
			const inRoles = (person.roles || []).some((r) =>
				r.toLowerCase().includes(q),
			);
			const inCommissions = (person.commissions || []).some((c) =>
				c.toLowerCase().includes(q),
			);

			return (
				inName || inClub || inRole || inFunctions || inRoles || inCommissions
			);
		},
		[searchQuery],
	);

	const filteredClubs = useMemo(() => {
		if (activeTab === "ORGANIZING") return [];

		return data.clubs
			.filter((club) => selectedClub === "ALL" || club.name === selectedClub)
			.map((club) => ({
				...club,
				members: club.members.filter(matchesQuery),
			}))
			.filter((club) => club.members.length > 0);
	}, [data.clubs, activeTab, selectedClub, matchesQuery]);

	const filteredOrganizing = useMemo(() => {
		if (activeTab === "CLUBS") return [];
		if (selectedClub !== "ALL") return [];
		return data.organizingTeam.filter(matchesQuery);
	}, [data.organizingTeam, activeTab, selectedClub, matchesQuery]);

	const renderRoles = (person) => {
		const items = [...(person.functions || []), ...(person.roles || [])].filter(
			Boolean,
		);

		if (items.length === 0) {
			return (
				<span className={styles.rolePlain}>
					{person.isOrganizing ? "Członek zespołu" : "Parlamentarzysta"}
				</span>
			);
		}

		return (
			<div className={styles.pills}>
				{items.map((label, idx) => (
					<span
						key={`${person.id}-role-${idx}`}
						className={
							person.isLead && idx === 0
								? `${styles.pill} ${styles.pillLead}`
								: styles.pill
						}
					>
						{label}
					</span>
				))}
			</div>
		);
	};

	const totalAll = data.totalParliamentarians + data.totalOrganizing;

	return (
		<div className={styles.page}>
			<header className={styles.topbar}>
				<div className={styles.topbarMain}>
					<p className={styles.eyebrow}>Skład osobowy</p>
					<h1 className={styles.title}>Parlamentarzyści</h1>
				</div>
				<p className={styles.subtitle}>
					{data.totalParliamentarians} parlamentarzystów · {data.clubs.length}{" "}
					klubów · {data.totalOrganizing} w zespole org.
				</p>
			</header>

			{isAdmin && (
				<section className={styles.adminPanel} aria-label="Zarządzanie składem">
					<form className={styles.adminClubForm} onSubmit={handleCreateClub}>
						<h2 className={styles.sectionTitle}>Dodaj klub lub koło</h2>
						<div className={styles.controlsRow}>
							<input
								type="text"
								className={styles.search}
								value={newClub.name}
								onChange={(e) =>
									setNewClub((prev) => ({ ...prev, name: e.target.value }))
								}
								placeholder="Nazwa klubu (np. Klub Młodych)"
								required
							/>
							<input
								type="text"
								className={styles.search}
								value={newClub.type}
								onChange={(e) =>
									setNewClub((prev) => ({ ...prev, type: e.target.value }))
								}
								placeholder="Typ (opcjonalnie)"
							/>
							<input
								type="color"
								value={newClub.color}
								onChange={(e) =>
									setNewClub((prev) => ({ ...prev, color: e.target.value }))
								}
								aria-label="Kolor klubu"
							/>
							<button
								type="submit"
								className={styles.refreshBtn}
								disabled={creatingClub}
							>
								{creatingClub ? "Dodawanie..." : "Dodaj klub"}
							</button>
						</div>
					</form>

					{editingPerson && (
						<form
							className={styles.adminEditForm}
							onSubmit={handleSavePersonEdit}
						>
							<h2 className={styles.sectionTitle}>
								Edycja przypisania: {editingPerson.name}
							</h2>
							<div className={styles.controlsRow}>
								<input
									type="text"
									className={styles.search}
									value={editForm.name}
									onChange={(e) =>
										setEditForm((prev) => ({ ...prev, name: e.target.value }))
									}
									placeholder="Imię i nazwisko"
									required
								/>
								<select
									className={styles.select}
									value={editForm.club}
									disabled={editForm.isOrganizing}
									onChange={(e) =>
										setEditForm((prev) => ({ ...prev, club: e.target.value }))
									}
								>
									<option value="">Bez klubu</option>
									{data.clubs.map((c) => (
										<option key={c.name} value={c.name}>
											{c.name}
										</option>
									))}
								</select>
								<select
									className={styles.select}
									value={editForm.role}
									onChange={(e) =>
										setEditForm((prev) => ({ ...prev, role: e.target.value }))
									}
								>
									<option value="member">member</option>
									<option value="marshal">marshal</option>
									<option value="admin">admin</option>
								</select>
								<label>
									<input
										type="checkbox"
										checked={editForm.isOrganizing}
										onChange={(e) =>
											setEditForm((prev) => ({
												...prev,
												isOrganizing: e.target.checked,
												club: e.target.checked
													? "Zespół Organizacyjny"
													: prev.club === "Zespół Organizacyjny"
														? ""
														: prev.club,
											}))
										}
									/>{" "}
									Zespół Organizacyjny
								</label>
							</div>
							<div className={styles.controlsRow}>
								<input
									type="text"
									className={styles.search}
									value={editForm.functionsText}
									onChange={(e) =>
										setEditForm((prev) => ({
											...prev,
											functionsText: e.target.value,
										}))
									}
									placeholder="Funkcje (oddzielone przecinkami)"
								/>
								<input
									type="text"
									className={styles.search}
									value={editForm.commissionsText}
									onChange={(e) =>
										setEditForm((prev) => ({
											...prev,
											commissionsText: e.target.value,
										}))
									}
									placeholder="Komisje (oddzielone przecinkami)"
								/>
								<button
									type="submit"
									className={styles.refreshBtn}
									disabled={savingEdit}
								>
									{savingEdit ? "Zapisywanie..." : "Zapisz zmiany"}
								</button>
								<button
									type="button"
									className={styles.refreshBtn}
									onClick={() => setEditingPerson(null)}
									disabled={savingEdit}
								>
									Anuluj
								</button>
							</div>
						</form>
					)}
				</section>
			)}

			<section className={styles.controls} aria-label="Filtrowanie listy">
				<div className={styles.tabs} role="tablist">
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "ALL"}
						className={
							activeTab === "ALL"
								? `${styles.tab} ${styles.tabActive}`
								: styles.tab
						}
						onClick={() => {
							setActiveTab("ALL");
							setSelectedClub("ALL");
						}}
					>
						Wszyscy
						<span className={styles.tabCount}>{totalAll}</span>
					</button>

					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "CLUBS"}
						className={
							activeTab === "CLUBS"
								? `${styles.tab} ${styles.tabActive}`
								: styles.tab
						}
						onClick={() => setActiveTab("CLUBS")}
					>
						Kluby parlamentarne
						<span className={styles.tabCount}>
							{data.totalParliamentarians}
						</span>
					</button>

					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "ORGANIZING"}
						className={
							activeTab === "ORGANIZING"
								? `${styles.tab} ${styles.tabActive}`
								: styles.tab
						}
						onClick={() => {
							setActiveTab("ORGANIZING");
							setSelectedClub("ALL");
						}}
					>
						Zespół Organizacyjny
						<span className={styles.tabCount}>{data.totalOrganizing}</span>
					</button>
				</div>

				<div className={styles.controlsRow}>
					<div className={styles.searchWrap}>
						<Search size={16} className={styles.searchIcon} />
						<input
							type="search"
							className={styles.search}
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="Szukaj po imieniu, nazwisku, funkcji lub komisji..."
							aria-label="Szukaj parlamentarzysty"
						/>
					</div>

					{activeTab !== "ORGANIZING" && (
						<div className={styles.field}>
							<label htmlFor="club-filter" className={styles.fieldLabel}>
								Klub lub koło
							</label>
							<select
								id="club-filter"
								className={styles.select}
								value={selectedClub}
								onChange={(e) => setSelectedClub(e.target.value)}
							>
								<option value="ALL">Wszystkie kluby</option>
								{data.clubs.map((club) => (
									<option key={club.name} value={club.name}>
										{club.name} ({club.members.length})
									</option>
								))}
							</select>
						</div>
					)}

					<button
						type="button"
						className={styles.refreshBtn}
						onClick={loadData}
						disabled={loading}
					>
						Odśwież
					</button>
				</div>
			</section>

			{notice && (
				<div className={styles.notice} role="status">
					{notice}
				</div>
			)}

			{error && (
				<div className={styles.error} role="alert">
					{error}
				</div>
			)}

			{loading ? (
				<p className={styles.muted}>Ładowanie składu osobowego...</p>
			) : filteredClubs.length === 0 && filteredOrganizing.length === 0 ? (
				<div className={styles.empty}>
					<h2 className={styles.emptyTitle}>Brak wyników</h2>
					<p className={styles.emptyText}>
						Nie znaleziono osób spełniających wybrane kryteria wyszukiwania.
					</p>
				</div>
			) : (
				<div className={styles.sections}>
					{/* SEKCJA: ZESPÓŁ ORGANIZACYJNY */}
					{filteredOrganizing.length > 0 && (
						<section
							className={styles.group}
							aria-labelledby="organizing-heading"
						>
							<div className={styles.groupHead}>
								<div className={styles.groupTitleWrap}>
									<span
										className={styles.clubMarker}
										style={{ backgroundColor: "#7a5514" }}
									/>
									<h2 id="organizing-heading" className={styles.groupTitle}>
										Zespół Organizacyjny
									</h2>
								</div>
								<span className={styles.groupCount}>
									{filteredOrganizing.length} os.
								</span>
							</div>

							{filteredOrganizing
								.filter((m) => m.isLead)
								.map((leader) => (
									<div key={leader.id} className={styles.leaderCard}>
										<div className={styles.leaderMain}>
											<span className={styles.leaderRoleLabel}>
												Koordynator Główny
											</span>
											<h3 className={styles.leaderName}>{leader.name}</h3>
											<span className={styles.leaderAffiliation}>
												{leader.club}
											</span>
										</div>
										{renderRoles(leader)}
									</div>
								))}

							<div className={styles.tableWrap}>
								<table className={styles.table}>
									<thead>
										<tr>
											<th className={styles.colIndex}>#</th>
											<th>Imię i nazwisko</th>
											<th>Pełnione funkcje / role</th>
											<th>Przynależność</th>
											{isAdmin && <th>Akcje</th>}
										</tr>
									</thead>
									<tbody>
										{filteredOrganizing.map((person, idx) => (
											<tr
												key={person.id}
												className={person.isLead ? styles.rowLead : undefined}
											>
												<td className={styles.colIndex}>{idx + 1}</td>
												<td className={styles.personName}>{person.name}</td>
												<td>{renderRoles(person)}</td>
												<td className={styles.affiliationText}>
													{person.club}
												</td>
												{isAdmin && (
													<td>
														<button
															type="button"
															className={styles.refreshBtn}
															onClick={() =>
																startEditingPerson(
																	person,
																	"Zespół Organizacyjny",
																)
															}
														>
															Edytuj
														</button>
													</td>
												)}
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</section>
					)}

					{/* SEKCJE: KLUBY PARLAMENTARNE */}
					{filteredClubs.map((club) => (
						<section key={club.name} className={styles.group}>
							<div className={styles.groupHead}>
								<div className={styles.groupTitleWrap}>
									<span
										className={styles.clubMarker}
										style={{
											backgroundColor: club.color || "#8a8378",
										}}
									/>
									<h2 className={styles.groupTitle}>{club.name}</h2>
									{club.type && (
										<span className={styles.groupType}>· {club.type}</span>
									)}
								</div>
								<span className={styles.groupCount}>
									{club.members.length} os.
								</span>
							</div>

							<div className={styles.tableWrap}>
								<table className={styles.table}>
									<thead>
										<tr>
											<th className={styles.colIndex}>#</th>
											<th>Imię i nazwisko</th>
											<th>Pełnione funkcje / role</th>
											<th>Przynależność</th>
											{isAdmin && <th>Akcje</th>}
										</tr>
									</thead>
									<tbody>
										{club.members.map((person, idx) => (
											<tr key={person.id}>
												<td className={styles.colIndex}>{idx + 1}</td>
												<td className={styles.personName}>{person.name}</td>
												<td>
													{renderRoles(person)}
													{person.commissions?.length > 0 && (
														<div className={styles.commissionsNote}>
															Komisje: {person.commissions.join(", ")}
														</div>
													)}
												</td>
												<td className={styles.affiliationText}>
													{person.club}
												</td>
												{isAdmin && (
													<td>
														<button
															type="button"
															className={styles.refreshBtn}
															onClick={() =>
																startEditingPerson(person, club.name)
															}
														>
															Edytuj
														</button>
													</td>
												)}
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</section>
					))}
				</div>
			)}
		</div>
	);
}
