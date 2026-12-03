import React, { createContext, useContext, useEffect, useState } from "react";
import { io } from "socket.io-client";

const SocketContext = createContext(null);

export const useSocket = () => {
	const context = useContext(SocketContext);
	if (!context) {
		throw new Error("useSocket must be used within a SocketProvider");
	}
	return context;
};

export const SocketProvider = ({ children }) => {
	const [socket, setSocket] = useState(null);
	const [isConnected, setIsConnected] = useState(false);

	useEffect(() => {
		const token = localStorage.getItem("token");
		if (!token) {
			setSocket(null);
			setIsConnected(false);
			return;
		}

		const newSocket = io(window.location.origin, {
			path: "/socket.io",
			auth: { token },
			transports: ["websocket", "polling"],
			reconnection: true,
			reconnectionDelay: 1000,
			reconnectionAttempts: 10,
		});

		setSocket(newSocket);

		const handleConnect = () => setIsConnected(true);
		const handleDisconnect = () => setIsConnected(false);
		const handleConnectError = () => setIsConnected(false);

		newSocket.on("connect", handleConnect);
		newSocket.on("disconnect", handleDisconnect);
		newSocket.on("connect_error", handleConnectError);

		return () => {
			newSocket.off("connect", handleConnect);
			newSocket.off("disconnect", handleDisconnect);
			newSocket.off("connect_error", handleConnectError);
			newSocket.disconnect();
			setSocket(null);
			setIsConnected(false);
		};
	}, []);

	return (
		<SocketContext.Provider value={{ socket, isConnected }}>
			{children}
		</SocketContext.Provider>
	);
};
