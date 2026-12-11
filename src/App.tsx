import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AdminDashboard } from './pages/AdminDashboard';
import { BillingDashboard } from './pages/BillingDashboard';
import { ClinicLoginPage } from './pages/ClinicLoginPage';
import { DoctorDashboard } from './pages/DoctorDashboard';
import { LabDashboard } from './pages/LabDashboard';
import { NursingDashboard } from './pages/NursingDashboard';
import { PatientDirectoryPage } from './pages/PatientDirectoryPage';
import { PharmacyDashboard } from './pages/PharmacyDashboard';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { WardsDashboard } from './pages/WardsDashboard';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            {/* Direct single-clinic staff & admin software entry */}
            <Route path="/" element={<ClinicLoginPage />} />
            <Route path="/login" element={<ClinicLoginPage />} />
            <Route path="/admin-login" element={<ClinicLoginPage />} />
            <Route path="/setup" element={<SetupWizardPage />} />

            {/* Clinic Staff & Admin Workspaces */}
            <Route
              path="/clinic/nursing"
              element={
                <ProtectedRoute allowedRoles={['nurse', 'admin', 'super_admin']}>
                  <NursingDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/doctor"
              element={
                <ProtectedRoute allowedRoles={['doctor', 'admin', 'super_admin']}>
                  <DoctorDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/laboratory"
              element={
                <ProtectedRoute allowedRoles={['lab', 'admin', 'super_admin']}>
                  <LabDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/pharmacy"
              element={
                <ProtectedRoute allowedRoles={['pharmacy', 'admin', 'super_admin']}>
                  <PharmacyDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/billing"
              element={
                <ProtectedRoute allowedRoles={['billing', 'admin', 'super_admin']}>
                  <BillingDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/wards"
              element={
                <ProtectedRoute allowedRoles={['nurse', 'doctor', 'admin', 'super_admin']}>
                  <WardsDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/admin"
              element={
                <ProtectedRoute allowedRoles={['admin', 'super_admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clinic/admin/patients"
              element={
                <ProtectedRoute allowedRoles={['admin', 'super_admin']}>
                  <PatientDirectoryPage />
                </ProtectedRoute>
              }
            />

            {/* Backwards-compatible internal navigation aliases */}
            <Route path="/portal/nursing" element={<Navigate to="/clinic/nursing" replace />} />
            <Route path="/portal/doctor" element={<Navigate to="/clinic/doctor" replace />} />
            <Route path="/portal/laboratory" element={<Navigate to="/clinic/laboratory" replace />} />
            <Route path="/portal/pharmacy" element={<Navigate to="/clinic/pharmacy" replace />} />
            <Route path="/portal/admin" element={<Navigate to="/clinic/admin" replace />} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
