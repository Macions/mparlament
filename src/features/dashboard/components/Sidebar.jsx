// src/features/dashboard/components/Sidebar.jsx
import ParlamentLogo from "../../../components/ParlamentLogo";
import { NavLink, useNavigate } from "react-router-dom";
import {
	Vote,
	FileText,
	FilePlus2,
	Users,
	Gavel,
	ClipboardCheck,
	LayoutDashboard,
	Settings2,
	LogOut,
	X,
} from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import styles from "./Sidebar.module.css";
import mainLogo from "../../../assets/main-logo.png";

export default function Sidebar({ mobileOpen = false, onClose }) {
	const { user, isAdmin, logout } = useAuth();
	const navigate = useNavigate();

	const canCoordinate =
		isAdmin ||
		user?.role === "admin" ||
		user?.role === "marshal" ||
		user?.permissions?.some?.((p) => p?.startsWith("MANAGE_"));

	const showNewResolution = false; // zmień na true, aby pokazać "Nowa uchwała"

	const links = [
		{ to: "/glosowania", label: "Głosowania", icon: Vote },
		{ to: "/uchwaly", label: "Uchwały", icon: FileText },
		...(showNewResolution
			? [{ to: "/zloz-uchwale", label: "Nowa uchwała", icon: FilePlus2 }]
			: []),
		{ to: "/parlamentarzysci", label: "Parlamentarzyści", icon: Users },
		{ to: "/posiedzenie", label: "Posiedzenie", icon: Gavel },
		...(isAdmin
			? [
					{
						to: "/frekwencja",
						label: "Frekwencja",
						icon: ClipboardCheck,
					},
				]
			: []),
		{
			to: "/koordynacja",
			label: canCoordinate ? "Koordynacja" : "Poprawki",
			icon: Settings2,
		},
	];

	const handleLogout = () => {
		logout();
		navigate("/zaloguj", { replace: true });
	};

	return (
		<aside
			className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""}`}
			aria-label="Nawigacja"
		>
			<div className={styles.brand}>
				<img
					src={mainLogo}
					alt="Parlament Młodych RP"
					className={styles.brandLogo}
				/>
				{onClose && (
					<button
						type="button"
						className={styles.closeBtn}
						onClick={onClose}
						aria-label="Zamknij menu"
					>
						<X size={18} />
					</button>
				)}
			</div>

			<nav className={styles.nav}>
				<NavLink
					to="/panel"
					end
					onClick={onClose}
					className={({ isActive }) =>
						isActive
							? `${styles.navItem} ${styles.navItemActive}`
							: styles.navItem
					}
				>
					<LayoutDashboard size={18} />
					Przegląd
				</NavLink>
				{links.map(({ to, label, icon: Icon }) => (
					<NavLink
						key={to}
						to={to}
						onClick={onClose}
						className={({ isActive }) =>
							isActive
								? `${styles.navItem} ${styles.navItemActive}`
								: styles.navItem
						}
					>
						<Icon size={18} />
						{label}
					</NavLink>
				))}
			</nav>

			<div className={styles.sidebarUser}>
				<div className={styles.avatar}>
					{(user?.name?.[0] || "?").toUpperCase()}
				</div>
				<div className={styles.identityText}>
					<strong className={styles.identityName}>{user?.name}</strong>
					{user?.club && (
						<span className={styles.identityClub}>{user.club}</span>
					)}
				</div>
				<button
					type="button"
					className={styles.logoutBtn}
					onClick={handleLogout}
					title="Wyloguj"
					aria-label="Wyloguj"
				>
					<LogOut size={16} />
				</button>
			</div>
		</aside>
	);
}
