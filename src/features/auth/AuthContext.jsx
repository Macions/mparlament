import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useState,
} from "react";

const AuthContext = createContext(null);

function resolveIsAdmin(data) {
	return Boolean(
		data &&
		(data.role === "admin" || data.permissions?.includes("MANAGE_RESOLUTIONS")),
	);
}

export function AuthProvider({ children }) {
	const [user, setUser] = useState(null);
	const [isAdmin, setIsAdmin] = useState(false);
	const [loading, setLoading] = useState(true);

	const applyUser = useCallback((nextUser) => {
		setUser(nextUser);
		setIsAdmin(resolveIsAdmin(nextUser));
	}, []);

	const logout = useCallback(() => {
		localStorage.removeItem("token");
		localStorage.removeItem("tokenExpiresAt");
		localStorage.removeItem("user");
		setUser(null);
		setIsAdmin(false);
	}, []);

	useEffect(() => {
		let cancelled = false;

		const fetchMe = async () => {
			const token = localStorage.getItem("token");
			if (!token) {
				if (!cancelled) {
					setUser(null);
					setIsAdmin(false);
					setLoading(false);
				}
				return;
			}

			try {
				const res = await fetch("/api/auth/me", {
					headers: { Authorization: `Bearer ${token}` },
				});
				if (!res.ok) throw new Error("Unauthorized");
				const data = await res.json();
				if (!cancelled) {
					applyUser(data);
				}
			} catch {
				if (!cancelled) {
					localStorage.removeItem("token");
					localStorage.removeItem("tokenExpiresAt");
					localStorage.removeItem("user");
					setUser(null);
					setIsAdmin(false);
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		};

		fetchMe();
		return () => {
			cancelled = true;
		};
	}, [applyUser]);

	return (
		<AuthContext.Provider
			value={{ user, isAdmin, loading, setUser: applyUser, logout }}
		>
			{children}
		</AuthContext.Provider>
	);
}

export function useAuth() {
	const ctx = useContext(AuthContext);
	if (!ctx) throw new Error("useAuth must be used within AuthProvider");
	return ctx;
}
