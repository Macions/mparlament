import { Navigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";

export default function Home() {
	const { user, loading } = useAuth();
	const hasToken = Boolean(localStorage.getItem("token"));

	if (loading && hasToken) {
		return null;
	}

	return <Navigate to={user || hasToken ? "/panel" : "/zaloguj"} replace />;
}