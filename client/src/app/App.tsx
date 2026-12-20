import AppRoutes from "./routes/AppRoutes";
import { AuthSessionProvider } from "../auth/AuthSessionProvider";

function App() {
  return (
    <AuthSessionProvider>
      <AppRoutes />
    </AuthSessionProvider>
  );
}

export default App;