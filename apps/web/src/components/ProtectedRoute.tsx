import { Navigate, Outlet, useLocation } from "react-router-dom";
import { LoadingScreen } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";

export const ProtectedRoute = () => {
  const { user, loading, signedOutVoluntarily } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingScreen />;
  }

  if (!user) {
    if (signedOutVoluntarily) {
      return <Navigate to="/login" replace />;
    }
    return <Navigate to="/login" replace state={{ from: location, reason: "auth_required" }} />;
  }

  return <Outlet />;
};
