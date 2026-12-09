import React from 'react';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation, Navigate } from "react-router-dom";
import Home from "./pages/Home";
import Auth from "./pages/Auth";
import Profile from "./pages/Profile";
import AdminDashboard from "./pages/AdminDashboard";
import NotFound from "./pages/NotFound";
import DominoTileDemo from "./components/DominoTileDemo";
import CanvasDemo from "./pages/CanvasDemo";
import TableDemo from "./pages/TableDemo";
import MensRedirect from "./pages/MensRedirect";
import { GameVisualControls } from "@/components/GameVisualControls";
import WegiHome from "./pages/WegiHome";
import WegiTable from "./pages/WegiTable";
import WegiScores from "./pages/WegiScores";
import WegiProfile from "./pages/WegiProfile";
import WegiAdmin from "./pages/WegiAdmin";
import { GameVisualSettingsProvider } from "@/hooks/useGameVisualSettings";

console.log('App.tsx: Creating QueryClient...');
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});
console.log('App.tsx: QueryClient created successfully');

// Hide visual controls on certain routes
const ConditionalControls: React.FC = () => {
  const location = useLocation();
  const hideOn = ['/scoreboard', '/tafel-demo', '/wegi'];
  const shouldHide = hideOn.some((p) => location.pathname.startsWith(p));
  if (shouldHide) return null;
  return <GameVisualControls />;
};

const App = () => {
  console.log('App component rendering...');
  
  try {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <GameVisualSettingsProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/admin" element={<AdminDashboard />} />
                <Route path="/single-player" element={<Navigate to="/wegi" replace />} />
                <Route path="/lobbies" element={<Navigate to="/wegi" replace />} />
                <Route path="/lobby/:lobbyId" element={<Navigate to="/wegi" replace />} />
                <Route path="/game/:gameId" element={<Navigate to="/wegi" replace />} />
                <Route path="/scoreboard" element={<Navigate to="/wegi/ranglijst" replace />} />
                <Route path="/demo" element={<DominoTileDemo />} />
                <Route path="/canvas-demo" element={<CanvasDemo />} />
                <Route path="/tafel-demo" element={<TableDemo />} />
                <Route path="/mens" element={<MensRedirect />} />
                <Route path="/wegi" element={<WegiHome />} />
                <Route path="/wegi/tafel/:id" element={<WegiTable />} />
                <Route path="/wegi/ranglijst" element={<WegiScores />} />
                <Route path="/wegi/profiel" element={<WegiProfile />} />
                <Route path="/wegi/beheer" element={<WegiAdmin />} />
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                <Route path="*" element={<NotFound />} />
              </Routes>
              <ConditionalControls />
            </BrowserRouter>
          </GameVisualSettingsProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );
  } catch (error) {
    console.error('Error in App component:', error);
    return <div>Something went wrong. Please refresh the page.</div>;
  }
};

export default App;