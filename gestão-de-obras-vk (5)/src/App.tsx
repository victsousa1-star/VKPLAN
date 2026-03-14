/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  LayoutDashboard, 
  HardHat, 
  ClipboardList, 
  DollarSign, 
  Plus, 
  Trash2, 
  Edit2, 
  ChevronRight, 
  LogOut, 
  User,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowLeft,
  Check,
  X,
  FileText,
  Eye,
  Upload,
  Wallet,
  Calendar,
  Folder,
  Share2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { auth, db } from './firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, onAuthStateChanged, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { collection, query, where, or, onSnapshot, addDoc, updateDoc, setDoc, doc, deleteDoc, getDoc, getDocs } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from './firestoreError';

import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---

type Status = 'Em Execução' | 'Pausada' | 'Finalizada';

interface Service {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  startDate?: string;
  endDate?: string;
  progress?: number;
  isMacro?: boolean;
  parentId?: string;
}

interface MeasurementPeriod {
  id: string;
  number: number;
  date: string;
}

interface Measurement {
  id: string;
  serviceId: string;
  periodId: string;
  date: string;
  quantity: number;
}

interface Invoice {
  id: string;
  number: string;
  date: string;
  value: number;
  fileName: string;
  fileData?: string;
  natureza?: string;
}

type DisbursementType = 'Obra Civil' | 'Instalações' | 'Equipamento';

interface Disbursement {
  id: string;
  date: string;
  value: number;
  type: DisbursementType;
  description: string;
}

interface Location {
  id: string;
  name: string;
  ownerId: string;
  sharedWith?: Record<string, any>;
  sharedEmails?: string[];
}

interface Project {
  id: string;
  name: string;
  locationId: string;
  startDate: string;
  status: Status;
  services: Service[];
  measurements: Measurement[];
  measurementPeriods?: MeasurementPeriod[];
  invoices: Invoice[];
  disbursements?: Disbursement[];
  enabledTabs?: string[];
  sharedId?: string;
  ownerId: string;
  sharedWith?: Record<string, any>;
  sharedEmails?: string[];
}

type Role = 'owner' | 'editor' | 'viewer' | 'none';

function usePermissions(location: Location | undefined, project: Project | undefined, user: any): { role: Role, allowedTabs: string[] } {
  return useMemo(() => {
    if (!user || !user.email) return { role: 'none', allowedTabs: [] };
    
    if ((location && location.ownerId === user.uid) || (project && project.ownerId === user.uid)) {
      return { role: 'owner', allowedTabs: AVAILABLE_TABS.map(t => t.id) };
    }

    if (location && location.sharedWith && location.sharedWith[user.email]) {
      const shared = location.sharedWith[user.email];
      return { role: shared.role, allowedTabs: shared.allowedTabs };
    }

    if (project && project.sharedWith && project.sharedWith[user.email]) {
      const shared = project.sharedWith[user.email] as any;
      // Handle both old format (string) and new format (object)
      if (typeof shared === 'string') {
        return { role: shared as Role, allowedTabs: AVAILABLE_TABS.map(t => t.id) };
      } else {
        return { role: shared.role, allowedTabs: shared.allowedTabs };
      }
    }

    return { role: 'none', allowedTabs: [] };
  }, [location, project, user]);
}

const TAB_PERMISSIONS: Record<string, Role[]> = {
  'financeiro': ['owner', 'editor'],
  'notas': ['owner', 'editor'],
  'desembolso': ['owner', 'editor'],
  'compartilhar': ['owner'],
};

function hasTabAccess(tabId: string, role: Role, allowedTabs: string[]): boolean {
  if (role === 'owner') return true;
  return allowedTabs.includes(tabId);
}
const AVAILABLE_TABS = [
  { id: 'servicos', label: 'Serviços' },
  { id: 'medicoes', label: 'Medições' },
  { id: 'financeiro', label: 'Financeiro' },
  { id: 'notas', label: 'Notas Fiscais' },
  { id: 'desembolso', label: 'Desembolso' },
  { id: 'cronograma', label: 'Cronograma' },
  { id: 'compartilhar', label: 'Compartilhar' }
];

// --- Mock Data ---

const INITIAL_LOCATIONS: Location[] = [
  { id: 'loc1', name: 'SRP', ownerId: 'admin' },
  { id: 'loc2', name: 'SDI', ownerId: 'admin' },
];

const INITIAL_PROJECTS: Project[] = [
  {
    id: '1',
    name: 'Residencial Bella Vista',
    locationId: 'loc1',
    startDate: '2024-01-15',
    status: 'Em Execução',
    services: [
      { id: 's1', name: 'Alvenaria de Vedação', unit: 'm²', quantity: 500, unitPrice: 45.00 },
      { id: 's2', name: 'Reboco Interno', unit: 'm²', quantity: 1200, unitPrice: 25.50 },
      { id: 's3', name: 'Pintura Látex', unit: 'm²', quantity: 1200, unitPrice: 18.00 },
    ],
    measurements: [
      { id: 'm1', serviceId: 's1', periodId: 'p1', date: '2024-02-10', quantity: 200 },
      { id: 'm2', serviceId: 's2', periodId: 'p1', date: '2024-02-15', quantity: 100 },
    ],
    measurementPeriods: [
      { id: 'p1', number: 1, date: '2024-02-15' }
    ],
    invoices: [],
    ownerId: 'admin'
  }
];

// --- Helpers ---

const calculateProjectStats = (project: Project) => {
  const nonMacroServices = project.services.filter(s => !s.isMacro);
  const totalValue = nonMacroServices.reduce((sum, s) => sum + (s.quantity * s.unitPrice), 0);
  const totalMeasured = project.measurements.reduce((sum, m) => {
    const service = project.services.find(s => s.id === m.serviceId);
    return sum + (m.quantity * (service?.unitPrice || 0));
  }, 0);
  const totalScheduledProgressValue = nonMacroServices.reduce((sum, s) => {
    return sum + ((s.progress || 0) / 100) * (s.quantity * s.unitPrice);
  }, 0);
  const totalInvoices = (project.invoices || []).reduce((sum, inv) => sum + inv.value, 0);
  const totalDisbursements = (project.disbursements || []).reduce((sum, d) => sum + d.value, 0);
  const percent = totalValue > 0 ? (totalScheduledProgressValue / totalValue) * 100 : 0;
  const percentInvoiced = totalValue > 0 ? (totalInvoices / totalValue) * 100 : 0;
  const percentDisbursed = totalValue > 0 ? (totalDisbursements / totalValue) * 100 : 0;
  return { totalValue, totalMeasured, totalScheduledProgressValue, totalInvoices, totalDisbursements, percent, percentInvoiced, percentDisbursed };
};

// --- Components ---

function removeUndefined(obj: any): any {
  if (obj === undefined) return undefined;
  if (obj === null || typeof obj !== 'object') return obj;
  
  // Preserve Date and other non-plain objects
  if (obj.constructor !== Object && !Array.isArray(obj)) return obj;

  if (Array.isArray(obj)) {
    return obj.map(removeUndefined).filter(v => v !== undefined);
  }
  
  const newObj: any = {};
  Object.keys(obj).forEach(key => {
    const val = removeUndefined(obj[key]);
    if (val !== undefined) {
      newObj[key] = val;
    }
  });
  return newObj;
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<Location[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser && currentUser.emailVerified) {
        // Ensure user document exists
        const userRef = doc(db, 'users', currentUser.uid);
        try {
          const userSnap = await getDoc(userRef);
          if (!userSnap.exists()) {
            await setDoc(userRef, {
              email: currentUser.email,
              role: 'user'
            });
          }
        } catch (error) {
          console.error("Error checking/creating user document:", error);
        }
      }
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const projectsQuery1 = query(
      collection(db, 'projects'),
      where('ownerId', '==', user.uid)
    );
    const projectsQuery2 = query(
      collection(db, 'projects'),
      where('sharedEmails', 'array-contains', user.email)
    );
    
    const unsubscribeProjects1 = onSnapshot(projectsQuery1, (snapshot) => {
      const projectsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
      setProjects(prev => {
        const otherProjects = prev.filter(p => p.ownerId !== user.uid);
        return [...projectsData, ...otherProjects];
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'projects');
    });
    
    const unsubscribeProjects2 = onSnapshot(projectsQuery2, (snapshot) => {
      const projectsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
      setProjects(prev => {
        const otherProjects = prev.filter(p => !p.sharedEmails?.includes(user.email));
        return [...projectsData, ...otherProjects];
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'projects');
    });

    const locationsQuery1 = query(
      collection(db, 'locations'),
      where('ownerId', '==', user.uid)
    );
    const locationsQuery2 = query(
      collection(db, 'locations'),
      where('sharedEmails', 'array-contains', user.email)
    );
    
    const unsubscribeLocations1 = onSnapshot(locationsQuery1, (snapshot) => {
      const locationsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Location));
      setLocations(prev => {
        const otherLocations = prev.filter(l => l.ownerId !== user.uid);
        return [...locationsData, ...otherLocations];
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'locations');
    });
    
    const unsubscribeLocations2 = onSnapshot(locationsQuery2, (snapshot) => {
      const locationsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Location));
      setLocations(prev => {
        const otherLocations = prev.filter(l => !l.sharedEmails?.includes(user.email));
        return [...locationsData, ...otherLocations];
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'locations');
    });
    
    return () => {
      unsubscribeProjects1();
      unsubscribeProjects2();
      unsubscribeLocations1();
      unsubscribeLocations2();
    };
  }, [user]);

  const handleLogout = async () => {
    await signOut(auth);
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Carregando...</div>;
  }

  if (!user || !user.emailVerified) {
    return <LoginScreen />;
  }

  const selectedProject = projects.find(p => p.id === selectedProjectId);
  const selectedLocation = locations.find(l => l.id === selectedLocationId);

  const handleBackToLocations = () => {
    setSelectedLocationId(null);
    setSelectedProjectId(null);
  };

  const handleBackToProjects = () => {
    setSelectedProjectId(null);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Navbar */}
      <nav className="bg-blue-700 text-black shadow-lg px-6 py-2 flex justify-between items-center">
        <div className="flex items-center gap-2 cursor-pointer" onClick={handleBackToLocations}>
          <HardHat className="w-8 h-8" />
          <h1 className="text-xl font-bold tracking-tight">VKPlan</h1>
        </div>
        <div className="flex items-center gap-4">
          {deferredPrompt && (
            <button
              onClick={() => {
                deferredPrompt.prompt();
                deferredPrompt.userChoice.then((choiceResult: any) => {
                  if (choiceResult.outcome === 'accepted') {
                    setDeferredPrompt(null);
                  }
                });
              }}
              className="text-sm bg-white text-blue-700 px-3 py-1.5 rounded-full font-bold hover:bg-blue-50 transition-colors"
            >
              Instalar App
            </button>
          )}
          <div className="flex items-center gap-2 text-sm bg-blue-800/20 px-3 py-1.5 rounded-full">
            <User className="w-4 h-4" />
            <span>{user.email}</span>
          </div>
          <button 
            onClick={handleLogout}
            className="p-2 hover:bg-blue-600 rounded-full transition-colors"
            title="Sair"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </nav>

      <main className="flex-1 p-4 max-w-7xl mx-auto w-full">
        <AnimatePresence mode="wait">
          {!selectedLocationId ? (
            <LocationList 
              locations={locations}
              projects={projects}
              onSelectLocation={setSelectedLocationId}
              onAddLocation={async (l) => {
                try {
                  const { id, ...locationData } = l;
                  const dataToSave = {
                    ...locationData,
                    sharedWith: locationData.sharedWith || {},
                    sharedEmails: Object.keys(locationData.sharedWith || {})
                  };
                  try {
                    await addDoc(collection(db, 'locations'), dataToSave);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.CREATE, 'locations');
                  }
                } catch (error) {
                  console.error("Error adding location:", error);
                  alert("Erro ao adicionar local: " + (error as Error).message);
                }
              }}
              onDeleteLocation={async (id) => {
                await deleteDoc(doc(db, 'locations', id));
                // Delete associated projects
                const projectsToDelete = projects.filter(p => p.locationId === id);
                for (const p of projectsToDelete) {
                  await deleteDoc(doc(db, 'projects', p.id));
                }
              }}
              onUpdateLocation={async (updated) => {
                const { id, ...locationData } = updated;
                const dataToSave = {
                  ...locationData,
                  sharedWith: locationData.sharedWith || {},
                  sharedEmails: Object.keys(locationData.sharedWith || {})
                };
                try {
                  await updateDoc(doc(db, 'locations', id), removeUndefined(dataToSave) as any);
                } catch (error) {
                  handleFirestoreError(error, OperationType.UPDATE, 'locations/' + id);
                }
                
                // Fetch all projects for this location
                const q = query(collection(db, 'projects'), where('locationId', '==', id));
                const querySnapshot = await getDocs(q);
                for (const docSnap of querySnapshot.docs) {
                  try {
                    await updateDoc(doc(db, 'projects', docSnap.id), removeUndefined({ 
                      sharedWith: updated.sharedWith || {},
                      sharedEmails: Object.keys(updated.sharedWith || {})
                    }) as any);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.UPDATE, 'projects/' + docSnap.id);
                  }
                }
              }}
              user={user}
            />
          ) : !selectedProjectId ? (
            <ProjectList 
              location={selectedLocation!}
              projects={projects.filter(p => p.locationId === selectedLocationId)} 
              onSelectProject={setSelectedProjectId} 
              onAddProject={async (p) => {
                try {
                  const { id, ...projectData } = p;
                  // Fetch location to get sharedEmails
                  const locationDoc = await getDoc(doc(db, 'locations', projectData.locationId));
                  const locationData = locationDoc.data();
                  
                  const dataToSave = {
                    ...projectData,
                    sharedWith: locationData?.sharedWith || {},
                    sharedEmails: locationData?.sharedEmails || []
                  };
                  try {
                    await addDoc(collection(db, 'projects'), dataToSave);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.CREATE, 'projects');
                  }
                } catch (error) {
                  console.error("Error adding project:", error);
                  alert("Erro ao adicionar obra: " + (error as Error).message);
                }
              }}
              onDeleteProject={async (id) => {
                await deleteDoc(doc(db, 'projects', id));
              }}
              onBack={handleBackToLocations}
              user={user}
            />
          ) : (
            <ProjectDashboard 
              project={selectedProject!} 
              location={selectedLocation!}
              user={user}
              onBack={handleBackToProjects}
              onUpdateProject={async (updated) => {
                const { id, ...projectData } = updated;
                try {
                  await updateDoc(doc(db, 'projects', id), removeUndefined(projectData) as any);
                } catch (error) {
                  handleFirestoreError(error, OperationType.UPDATE, 'projects/' + id);
                }
              }}
              onUpdateLocation={async (updated) => {
                const { id, ...locationData } = updated;
                const dataToSave = {
                  ...locationData,
                  sharedWith: locationData.sharedWith || {},
                  sharedEmails: Object.keys(locationData.sharedWith || {})
                };
                try {
                  await updateDoc(doc(db, 'locations', id), removeUndefined(dataToSave) as any);
                } catch (error) {
                  handleFirestoreError(error, OperationType.UPDATE, 'locations/' + id);
                }
                
                // Fetch all projects for this location
                const q = query(collection(db, 'projects'), where('locationId', '==', id));
                const querySnapshot = await getDocs(q);
                for (const docSnap of querySnapshot.docs) {
                  try {
                    await updateDoc(doc(db, 'projects', docSnap.id), removeUndefined({ 
                      sharedWith: updated.sharedWith || {},
                      sharedEmails: Object.keys(updated.sharedWith || {})
                    }) as any);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.UPDATE, 'projects/' + docSnap.id);
                  }
                }
              }}
              onDeleteProject={async () => {
                await deleteDoc(doc(db, 'projects', selectedProject!.id));
                handleBackToProjects();
              }}
            />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

function ShareProjectModal({ project, onClose }: { project: Project, onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');

  const handleShare = async () => {
    if (!email) return;
    const cleanEmail = email.trim().toLowerCase();
    const sharedWith = project.sharedWith || {};
    sharedWith[cleanEmail] = role;
    const sharedEmails = Object.keys(sharedWith);
    try {
      await updateDoc(doc(db, 'projects', project.id), removeUndefined({ sharedWith, sharedEmails }) as any);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'projects/' + project.id);
    }
    setEmail('');
  };

  const handleRemove = async (emailToRemove: string) => {
    const sharedWith = { ...(project.sharedWith || {}) };
    delete sharedWith[emailToRemove];
    const sharedEmails = Object.keys(sharedWith);
    try {
      await updateDoc(doc(db, 'projects', project.id), removeUndefined({ sharedWith, sharedEmails }) as any);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'projects/' + project.id);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
        <h3 className="text-lg font-bold mb-4">Compartilhar {project.name}</h3>
        
        <div className="flex gap-2 mb-6">
          <input 
            type="email" 
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="flex-1 p-2 border rounded"
            placeholder="E-mail do usuário"
          />
          <select value={role} onChange={e => setRole(e.target.value as 'viewer' | 'editor')} className="p-2 border rounded">
            <option value="viewer">Visualizador</option>
            <option value="editor">Editor</option>
          </select>
          <button onClick={handleShare} className="px-4 py-2 bg-blue-700 text-white rounded font-medium">Adicionar</button>
        </div>

        {project.sharedWith && Object.keys(project.sharedWith).length > 0 && (
          <div className="mb-6">
            <h4 className="text-sm font-semibold text-gray-700 mb-2">Pessoas com acesso:</h4>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {Object.entries(project.sharedWith).map(([sharedEmail, sharedRole]) => (
                <div key={sharedEmail} className="flex justify-between items-center bg-gray-50 p-2 rounded border">
                  <div>
                    <p className="text-sm font-medium">{sharedEmail}</p>
                    <p className="text-xs text-gray-500">{sharedRole === 'editor' ? 'Editor' : 'Visualizador'}</p>
                  </div>
                  <button 
                    onClick={() => handleRemove(sharedEmail)}
                    className="text-red-500 hover:text-red-700 text-sm font-medium px-2 py-1"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button onClick={onClose} className="px-4 py-2 bg-gray-200 rounded font-medium">Concluir</button>
        </div>
      </div>
    </div>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLogin, setIsLogin] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      if (isLogin) {
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        if (!userCredential.user.emailVerified) {
          setError('Por favor, verifique seu e-mail antes de entrar.');
          await signOut(auth);
        }
      } else {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(userCredential.user);
        setMessage('Conta criada! Verifique seu e-mail para confirmar.');
        setIsLogin(true);
      }
    } catch (err: any) {
      if (err.code === 'auth/email-already-in-use') {
        setError('Este e-mail já está cadastrado. Por favor, clique em "Entrar".');
      } else if (err.code === 'auth/invalid-credential') {
        setError('E-mail ou senha incorretos.');
      } else {
        setError(err.message);
      }
    }
  };

  const handleResetPassword = async () => {
    if (!email) {
      setError('Por favor, insira seu e-mail para redefinir a senha.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      setMessage('E-mail de redefinição de senha enviado! Verifique sua caixa de entrada.');
      setError('');
    } catch (err: any) {
      if (err.code === 'auth/user-not-found') {
        setError('E-mail não encontrado. Verifique se o e-mail está correto.');
      } else {
        setError(err.message);
      }
    }
  };

  return (
    <div className="min-h-screen bg-blue-900 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-2xl shadow-2xl p-8 w-full max-w-md"
      >
        <div className="flex flex-col items-center mb-8">
          <div className="bg-blue-100 p-4 rounded-full mb-4">
            <HardHat className="w-12 h-12 text-blue-700" />
          </div>
          <h2 className="text-3xl font-bold text-gray-800">VKPlan</h2>
          <p className="text-gray-500">Gestão de Obras e Medições</p>
        </div>

        <div className="flex mb-6 border-b">
          <button 
            className={`flex-1 py-2 font-bold ${isLogin ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
            onClick={() => setIsLogin(true)}
          >
            Entrar
          </button>
          <button 
            className={`flex-1 py-2 font-bold ${!isLogin ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
            onClick={() => setIsLogin(false)}
          >
            Criar Conta
          </button>
        </div>

        {error && <p className="text-red-500 text-sm mb-4">{error}</p>}
        {message && <p className="text-green-500 text-sm mb-4">{message}</p>}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">E-mail</label>
            <input 
              type="email" 
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              placeholder="seu@email.com"
            />
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="block text-sm font-medium text-gray-700">Senha</label>
              {isLogin && (
                <button 
                  type="button" 
                  onClick={handleResetPassword}
                  className="text-sm text-blue-600 hover:text-blue-800"
                >
                  Esqueceu a senha?
                </button>
              )}
            </div>
            <input 
              type="password" 
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              placeholder="••••••••"
            />
          </div>
          <button 
            type="submit"
            className="w-full bg-blue-700 text-white font-bold py-3 rounded-lg hover:bg-blue-800 transition-colors shadow-lg"
          >
            {isLogin ? 'Entrar' : 'Criar Conta'}
          </button>
        </form>
      </motion.div>
    </div>
  );
}

// --- Location List ---

function LocationList({ locations, projects, onSelectLocation, onAddLocation, onDeleteLocation, onUpdateLocation, user }: { 
  locations: Location[],
  projects: Project[], 
  onSelectLocation: (id: string) => void,
  onAddLocation: (l: Location) => void,
  onDeleteLocation: (id: string) => void,
  onUpdateLocation: (l: Location) => void,
  user: any
}) {
  const [showModal, setShowModal] = useState(false);
  const [locationToDelete, setLocationToDelete] = useState<Location | null>(null);
  const [locationToShare, setLocationToShare] = useState<Location | null>(null);
  const [newName, setNewName] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const newLocation: Location = {
      id: Math.random().toString(36).substr(2, 9),
      name: newName,
      ownerId: user.uid
    };
    onAddLocation(newLocation);
    setShowModal(false);
    setNewName('');
  };

  const handleDelete = () => {
    if (locationToDelete) {
      onDeleteLocation(locationToDelete.id);
      setLocationToDelete(null);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="space-y-8"
    >
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-gray-800">Locais de Obra</h2>
        <button 
          onClick={() => setShowModal(true)}
          className="bg-blue-700 text-black px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-blue-800 transition-colors shadow-md"
        >
          <Plus className="w-5 h-5" />
          Novo Local
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {locations.map(location => {
          const locationProjects = projects.filter(p => p.locationId === location.id);
          let locTotalValue = 0;
          let locTotalMeasured = 0;
          let locTotalScheduledProgressValue = 0;
          let locTotalInvoices = 0;
          let locTotalDisbursements = 0;

          locationProjects.forEach(p => {
            const stats = calculateProjectStats(p);
            locTotalValue += stats.totalValue;
            locTotalMeasured += stats.totalMeasured;
            locTotalScheduledProgressValue += stats.totalScheduledProgressValue;
            locTotalInvoices += stats.totalInvoices;
            locTotalDisbursements += stats.totalDisbursements;
          });

          const locPhysicalPercent = locTotalValue > 0 ? (locTotalScheduledProgressValue / locTotalValue) * 100 : 0;
          const locFinancialPercent = locTotalValue > 0 ? (locTotalInvoices / locTotalValue) * 100 : 0;
          const locDisbursementPercent = locTotalValue > 0 ? (locTotalDisbursements / locTotalValue) * 100 : 0;

          return (
            <motion.div 
              key={location.id}
              whileHover={{ y: -4 }}
              onClick={() => onSelectLocation(location.id)}
              className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition-all cursor-pointer group relative"
            >
              <div className="flex justify-between items-start mb-4">
                <div className="bg-blue-50 p-3 rounded-xl group-hover:bg-blue-100 transition-colors">
                  <LayoutDashboard className="w-6 h-6 text-blue-700" />
                </div>
                <div className="flex items-center gap-2">
                  {location.ownerId === user.uid && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLocationToShare(location);
                      }}
                      className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-all"
                      title="Compartilhar Local"
                    >
                      <Share2 className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setLocationToDelete(location);
                    }}
                    className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-all"
                    title="Excluir Local"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                  <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-blue-600 transition-colors" />
                </div>
              </div>
              
              <h3 className="text-xl font-bold text-gray-800 mb-1">{location.name}</h3>
              <p className="text-xs text-gray-500 mb-6 font-medium uppercase tracking-wider">Painel do Local</p>
              
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                  <p className="text-[10px] font-bold text-gray-400 uppercase mb-1">Valor Total</p>
                  <p className="text-sm font-black text-blue-700">
                    {locTotalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </p>
                </div>
                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                  <p className="text-[10px] font-bold text-gray-400 uppercase mb-1">Obras</p>
                  <p className="text-sm font-black text-gray-800">{locationProjects.length}</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-gray-500 uppercase">
                    <span>Avanço Físico</span>
                    <span>{locPhysicalPercent.toFixed(1)}%</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                    <div className="bg-blue-600 h-full" style={{ width: `${locPhysicalPercent}%` }}></div>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-gray-500 uppercase">
                    <span>Avanço Financeiro</span>
                    <span>{locTotalInvoices.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                    <div className="bg-emerald-600 h-full" style={{ width: `${locFinancialPercent}%` }}></div>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-gray-500 uppercase">
                    <span>Desembolso Realizado</span>
                    <span>{locTotalDisbursements.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                    <div className="bg-amber-600 h-full" style={{ width: `${locDisbursementPercent}%` }}></div>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Modal de Confirmação de Exclusão */}
      {locationToDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-xl p-6 w-full max-w-md shadow-2xl"
          >
            <div className="flex items-center gap-3 text-red-600 mb-4">
              <AlertCircle className="w-8 h-8" />
              <h3 className="text-xl font-bold">Excluir Local?</h3>
            </div>
            <p className="text-gray-600 mb-6">
              Você está prestes a excluir o local <span className="font-bold text-gray-800">"{locationToDelete.name}"</span>. 
              Isso removerá permanentemente o local e <span className="font-bold text-red-600">todas as obras vinculadas a ele</span>. 
              Esta ação não pode ser desfeita.
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setLocationToDelete(null)}
                className="flex-1 py-2 border rounded-lg hover:bg-gray-50 transition-colors font-semibold"
              >
                Cancelar
              </button>
              <button 
                onClick={handleDelete}
                className="flex-1 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-semibold shadow-lg"
              >
                Confirmar Exclusão
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {locationToShare && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white p-6 rounded-xl w-full max-w-lg shadow-xl">
            <TabCompartilhar location={locationToShare} onUpdateLocation={(l) => {
              onUpdateLocation(l);
              setLocationToShare(null);
            }} />
            <button onClick={() => setLocationToShare(null)} className="mt-4 w-full p-2 text-gray-500 hover:text-gray-700">Fechar</button>
          </div>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-xl p-6 w-full max-w-md shadow-2xl relative"
          >
            <button 
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Cadastrar Novo Local</h3>
            <form onSubmit={handleAdd} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Nome do Local (ex: SRP, SDI)</label>
                <input 
                  type="text" required value={newName} onChange={e => setNewName(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Ex: SRP"
                />
              </div>
              <button 
                type="submit"
                className="w-full bg-blue-700 text-black font-bold py-2 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Salvar Local
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

// --- Project List ---

function ProjectList({ location, projects, onSelectProject, onAddProject, onDeleteProject, onBack, user }: { 
  location: Location,
  projects: Project[], 
  onSelectProject: (id: string) => void,
  onAddProject: (p: Project) => void,
  onDeleteProject: (id: string) => void,
  onBack: () => void,
  user: any
}) {
  const [showModal, setShowModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newStatus, setNewStatus] = useState<Status>('Em Execução');

  const locationStats = useMemo(() => {
    let totalValue = 0;
    let totalMeasured = 0;
    let totalScheduledProgressValue = 0;
    let totalInvoices = 0;
    let totalDisbursements = 0;

    projects.forEach(p => {
      const stats = calculateProjectStats(p);
      totalValue += stats.totalValue;
      totalMeasured += stats.totalMeasured;
      totalScheduledProgressValue += stats.totalScheduledProgressValue;
      totalInvoices += stats.totalInvoices;
      totalDisbursements += stats.totalDisbursements;
    });

    const physicalPercent = totalValue > 0 ? (totalScheduledProgressValue / totalValue) * 100 : 0;
    const financialPercent = totalValue > 0 ? (totalInvoices / totalValue) * 100 : 0;
    const disbursementPercent = totalValue > 0 ? (totalDisbursements / totalValue) * 100 : 0;

    return { totalValue, totalMeasured, totalScheduledProgressValue, totalInvoices, totalDisbursements, physicalPercent, financialPercent, disbursementPercent };
  }, [projects]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const newProject: Project = {
      id: Math.random().toString(36).substr(2, 9),
      name: newName,
      locationId: location.id,
      startDate: newDate,
      status: newStatus,
      services: [],
      measurements: [],
      invoices: [],
      enabledTabs: AVAILABLE_TABS.map(t => t.id),
      ownerId: user.uid,
      sharedWith: location.sharedWith || {},
      sharedEmails: location.sharedEmails || []
    };
    onAddProject(newProject);
    setShowModal(false);
    setNewName('');
    setNewDate('');
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="space-y-6"
    >
      <div className="flex items-center gap-4 mb-2">
        <button 
          onClick={onBack}
          className="p-2 hover:bg-gray-100 rounded-full transition-colors"
        >
          <ArrowLeft className="w-6 h-6 text-gray-600" />
        </button>
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Obras em {location.name}</h2>
          <p className="text-sm text-gray-500">Gestão de projetos para este local</p>
        </div>
      </div>

      {/* Dashboard do Local */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Valor Total no Local</p>
          <p className="text-xl font-black text-blue-700">
            {locationStats.totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Avanço Físico</p>
          <div className="flex items-center gap-3">
            <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
              <div className="bg-blue-600 h-full" style={{ width: `${locationStats.physicalPercent}%` }}></div>
            </div>
            <span className="text-lg font-bold text-blue-700">{locationStats.physicalPercent.toFixed(1)}%</span>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Avanço Financeiro</p>
          <div className="flex items-center gap-3">
            <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
              <div className="bg-emerald-600 h-full" style={{ width: `${locationStats.financialPercent}%` }}></div>
            </div>
            <span className="text-sm font-bold text-emerald-700">
              {locationStats.totalInvoices.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </span>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Desembolso Realizado</p>
          <div className="flex items-center gap-3">
            <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
              <div className="bg-amber-600 h-full" style={{ width: `${locationStats.disbursementPercent}%` }}></div>
            </div>
            <span className="text-sm font-bold text-amber-700">
              {locationStats.totalDisbursements.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center">
        <h3 className="text-lg font-bold text-gray-800">Lista de Obras</h3>
        <button 
          onClick={() => setShowModal(true)}
          className="bg-blue-700 text-black px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-blue-800 transition-colors shadow-md"
        >
          <Plus className="w-5 h-5" />
          Nova Obra
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full text-left min-w-[800px]">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-6 py-4 font-semibold text-gray-600">Nome da Obra</th>
              <th className="px-6 py-4 font-semibold text-gray-600">Valor Total</th>
              <th className="px-6 py-4 font-semibold text-gray-600">% Executado</th>
              <th className="px-6 py-4 font-semibold text-gray-600">Status</th>
              <th className="px-6 py-4 font-semibold text-gray-600 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {projects.map(project => {
              const { totalValue, percent } = calculateProjectStats(project);
              return (
                <tr key={project.id} className="hover:bg-gray-50 transition-colors group">
                  <td className="px-6 py-4 font-medium text-gray-800">{project.name}</td>
                  <td className="px-6 py-4 text-gray-600">
                    {totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-gray-500 uppercase">
                        <span>Progresso</span>
                        <span>{percent.toFixed(1)}%</span>
                      </div>
                      <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden border border-gray-100">
                        <div className="bg-blue-600 h-full rounded-full" style={{ width: `${percent}%` }}></div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <StatusBadge status={project.status} />
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-3">
                      <button 
                        onClick={() => onSelectProject(project.id)}
                        className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1"
                      >
                        Acessar <ChevronRight className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setProjectToDelete(project.id);
                          setShowConfirmModal(true);
                        }}
                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
                        title="Excluir obra"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showConfirmModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-xl p-6 w-full max-w-sm shadow-2xl"
          >
            <div className="flex items-center gap-3 text-red-600 mb-4">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold">Excluir Obra</h3>
            </div>
            <p className="text-gray-600 mb-6">
              Tem certeza que deseja excluir esta obra? Todos os dados associados (serviços, medições, notas, etc.) serão permanentemente apagados.
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => {
                  setShowConfirmModal(false);
                  setProjectToDelete(null);
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors font-medium"
              >
                Cancelar
              </button>
              <button 
                onClick={() => {
                  if (projectToDelete) {
                    onDeleteProject(projectToDelete);
                    setShowConfirmModal(false);
                    setProjectToDelete(null);
                  }
                }}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium"
              >
                Excluir
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-xl p-6 w-full max-w-md shadow-2xl relative"
          >
            <button 
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Cadastrar Nova Obra</h3>
            <form onSubmit={handleAdd} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Nome da Obra</label>
                <input 
                  type="text" required value={newName} onChange={e => setNewName(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Data de Início</label>
                <input 
                  type="date" required value={newDate} onChange={e => setNewDate(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Status</label>
                <select 
                  value={newStatus} onChange={e => setNewStatus(e.target.value as Status)}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Em Execução">Em Execução</option>
                  <option value="Pausada">Pausada</option>
                  <option value="Finalizada">Finalizada</option>
                </select>
              </div>
              <div className="flex gap-3 pt-4">
                <button 
                  type="button" onClick={() => setShowModal(false)}
                  className="flex-1 py-2 border rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit"
                  className="flex-1 py-2 bg-blue-700 text-black rounded-lg hover:bg-blue-800 transition-colors"
                >
                  Salvar
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

// --- Project Dashboard ---

function ProjectDashboard({ project, location, user, onBack, onUpdateProject, onUpdateLocation, onDeleteProject }: { 
  project: Project, 
  location: Location,
  user: any,
  onBack: () => void,
  onUpdateProject: (p: Project) => void,
  onUpdateLocation: (l: Location) => void,
  onDeleteProject: () => void
}) {
  const { role, allowedTabs } = usePermissions(location, project, user);
  const projectTabs = AVAILABLE_TABS.map(t => t.id).filter(tabId => hasTabAccess(tabId, role, allowedTabs));
  const [activeTab, setActiveTab] = useState<'resumo' | 'servicos' | 'medicoes' | 'financeiro' | 'notas' | 'desembolso' | 'cronograma' | 'compartilhar'>('resumo');
  const [showEditModal, setShowEditModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [newName, setNewName] = useState(project.name);
  const [pendingTabs, setPendingTabs] = useState<string[]>([]);
  const [pendingName, setPendingName] = useState('');

  // Calculations
  const stats = useMemo(() => {
    const nonMacroServices = project.services.filter(s => !s.isMacro);
    const totalValue = nonMacroServices.reduce((sum, s) => sum + (s.quantity * s.unitPrice), 0);
    const totalMeasured = project.measurements.reduce((sum, m) => {
      const service = project.services.find(s => s.id === m.serviceId);
      return sum + (m.quantity * (service?.unitPrice || 0));
    }, 0);
    const totalScheduledProgressValue = nonMacroServices.reduce((sum, s) => {
      return sum + ((s.progress || 0) / 100) * (s.quantity * s.unitPrice);
    }, 0);
    const totalInvoices = (project.invoices || []).reduce((sum, inv) => sum + inv.value, 0);
    const totalDisbursements = (project.disbursements || []).reduce((sum, d) => sum + d.value, 0);
    
    const balance = totalValue - totalMeasured;
    const percent = totalValue > 0 ? (totalScheduledProgressValue / totalValue) * 100 : 0;
    const percentInvoiced = totalValue > 0 ? (totalInvoices / totalValue) * 100 : 0;
    const percentDisbursed = totalValue > 0 ? (totalDisbursements / totalValue) * 100 : 0;
    
    return { totalValue, totalMeasured, totalScheduledProgressValue, balance, percent, totalInvoices, percentInvoiced, totalDisbursements, percentDisbursed };
  }, [project]);

  const serviceStats = useMemo(() => {
    return project.services.map(s => {
      if (s.isMacro) {
        const children = project.services.filter(child => child.parentId === s.id);
        const totalValue = children.reduce((sum, child) => sum + (child.quantity * child.unitPrice), 0);
        const measuredValue = children.reduce((sum, child) => {
          const measuredQty = project.measurements
            .filter(m => m.serviceId === child.id)
            .reduce((sumM, m) => sumM + m.quantity, 0);
          return sum + (measuredQty * child.unitPrice);
        }, 0);
        
        return {
          ...s,
          measuredQty: 0,
          balance: 0,
          totalValue,
          measuredValue
        };
      }

      const measuredQty = project.measurements
        .filter(m => m.serviceId === s.id)
        .reduce((sum, m) => sum + m.quantity, 0);
      return {
        ...s,
        measuredQty,
        balance: s.quantity - measuredQty,
        totalValue: s.quantity * s.unitPrice,
        measuredValue: measuredQty * s.unitPrice
      };
    });
  }, [project]);

  return (
    <motion.div 
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-4"
    >
      <div className="flex items-center gap-4">
        <button 
          onClick={onBack}
          className="p-2 hover:bg-gray-200 rounded-full transition-colors"
        >
          <ArrowLeft className="w-6 h-6 text-gray-600" />
        </button>
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-bold text-gray-800">{project.name}</h2>
            <button 
              onClick={() => {
                setNewName(project.name);
                setPendingTabs(projectTabs);
                setShowEditModal(true);
              }}
              className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-colors"
              title="Editar obra"
            >
              <Edit2 className="w-4 h-4" />
            </button>
            <button 
              onClick={() => setShowConfirmModal(true)}
              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
              title="Excluir obra"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Clock className="w-4 h-4" />
            Início: {new Date(project.startDate).toLocaleDateString('pt-BR')}
            <span className="mx-2">•</span>
            <StatusBadge status={project.status} />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 overflow-x-auto">
        <TabButton active={activeTab === 'resumo'} onClick={() => setActiveTab('resumo')} icon={<LayoutDashboard className="w-4 h-4" />} label="Resumo" />
        {projectTabs.includes('servicos') && <TabButton active={activeTab === 'servicos'} onClick={() => setActiveTab('servicos')} icon={<ClipboardList className="w-4 h-4" />} label="Serviços" />}
        {projectTabs.includes('medicoes') && <TabButton active={activeTab === 'medicoes'} onClick={() => setActiveTab('medicoes')} icon={<CheckCircle2 className="w-4 h-4" />} label="Medições" />}
        {projectTabs.includes('financeiro') && <TabButton active={activeTab === 'financeiro'} onClick={() => setActiveTab('financeiro')} icon={<DollarSign className="w-4 h-4" />} label="Financeiro" />}
        {projectTabs.includes('notas') && <TabButton active={activeTab === 'notas'} onClick={() => setActiveTab('notas')} icon={<FileText className="w-4 h-4" />} label="Notas Fiscais" />}
        {projectTabs.includes('desembolso') && <TabButton active={activeTab === 'desembolso'} onClick={() => setActiveTab('desembolso')} icon={<Wallet className="w-4 h-4" />} label="Desembolso" />}
        {projectTabs.includes('cronograma') && <TabButton active={activeTab === 'cronograma'} onClick={() => setActiveTab('cronograma')} icon={<Calendar className="w-4 h-4" />} label="Cronograma" />}
        {projectTabs.includes('compartilhar') && <TabButton active={activeTab === 'compartilhar'} onClick={() => setActiveTab('compartilhar')} icon={<Share2 className="w-4 h-4" />} label="Compartilhar" />}
      </div>

      {/* Tab Content */}
      <div className="py-2">
        {activeTab === 'resumo' && (
          <TabResumo 
            stats={stats} 
            project={project} 
            serviceStats={serviceStats} 
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'servicos' && (
          <TabServicos 
            services={serviceStats} 
            onAdd={(s) => onUpdateProject({ ...project, services: [...project.services, s] })}
            onDelete={(id) => {
              const childrenIds = project.services.filter(s => s.parentId === id).map(s => s.id);
              const idsToDelete = [id, ...childrenIds];
              onUpdateProject({ 
                ...project, 
                services: project.services.filter(s => !idsToDelete.includes(s.id)),
                measurements: project.measurements.filter(m => !idsToDelete.includes(m.serviceId))
              });
            }}
            onUpdate={(id, qty) => onUpdateProject({
              ...project,
              services: project.services.map(s => s.id === id ? { ...s, quantity: qty } : s)
            })}
          />
        )}
        {activeTab === 'medicoes' && (
          <TabMedicoes 
            project={project}
            serviceStats={serviceStats}
            onAddMeasurement={(m) => onUpdateProject({ ...project, measurements: [...project.measurements, m] })}
            onDeleteMeasurement={(id) => onUpdateProject({ ...project, measurements: project.measurements.filter(m => m.id !== id) })}
            onUpdateMeasurement={(id, qty) => onUpdateProject({
              ...project,
              measurements: project.measurements.map(m => m.id === id ? { ...m, quantity: qty } : m)
            })}
            onAddPeriod={(p) => onUpdateProject({ ...project, measurementPeriods: [...(project.measurementPeriods || []), p] })}
            onDeletePeriod={(id) => onUpdateProject({ 
              ...project, 
              measurementPeriods: (project.measurementPeriods || []).filter(p => p.id !== id),
              measurements: project.measurements.filter(m => m.periodId !== id)
            })}
          />
        )}
        {activeTab === 'financeiro' && <TabFinanceiro project={project} stats={stats} />}
        {activeTab === 'notas' && (
          <TabNotasFiscais 
            project={project}
            onAdd={(inv) => onUpdateProject({ ...project, invoices: [...(project.invoices || []), inv] })}
            onDelete={(id) => onUpdateProject({ ...project, invoices: (project.invoices || []).filter(inv => inv.id !== id) })}
          />
        )}
        {activeTab === 'desembolso' && (
          <TabDesembolso 
            project={project}
            onAdd={(d) => onUpdateProject({ ...project, disbursements: [...(project.disbursements || []), d] })}
            onDelete={(id) => onUpdateProject({ ...project, disbursements: (project.disbursements || []).filter(d => d.id !== id) })}
          />
        )}
        {activeTab === 'cronograma' && (
          <TabCronograma 
            project={project}
            onUpdateService={(id, updates) => onUpdateProject({
              ...project,
              services: project.services.map(s => s.id === id ? { ...s, ...updates } : s)
            })}
          />
        )}
        {activeTab === 'compartilhar' && (
          <TabCompartilharProjeto 
            project={project}
            onUpdateProject={onUpdateProject}
          />
        )}
      </div>

      <AnimatePresence>
        {showEditModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          >
            <motion.div 
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-gray-100 flex justify-between items-center">
                <h3 className="text-xl font-bold text-gray-800">Editar Obra</h3>
                <button 
                  onClick={() => setShowEditModal(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={(e) => {
                e.preventDefault();
                if (newName.trim()) {
                  onUpdateProject({ ...project, name: newName.trim() });
                  setShowEditModal(false);
                }
              }} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nome da Obra</label>
                  <input 
                    type="text" 
                    required
                    value={newName}
                    onChange={e => setNewName(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                    placeholder="Nome da obra"
                    autoFocus
                  />
                </div>
                <div className="flex gap-3 pt-4">
                  <button 
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors font-medium"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium"
                  >
                    Salvar
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showConfirmModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          >
            <motion.div 
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden p-6"
            >
              <div className="flex items-center gap-3 text-red-600 mb-4">
                <AlertTriangle className="w-6 h-6" />
                <h3 className="text-lg font-bold">Excluir Obra</h3>
              </div>
              <p className="text-gray-600 mb-6">
                Tem certeza que deseja excluir a obra <strong className="text-gray-900">"{project.name}"</strong>? Todos os dados associados serão permanentemente apagados.
              </p>
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowConfirmModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors font-medium"
                >
                  Cancelar
                </button>
                <button 
                  onClick={() => {
                    onDeleteProject();
                    setShowConfirmModal(false);
                  }}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium"
                >
                  Excluir
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// --- Sub-Tabs ---

function TabResumo({ stats, project, serviceStats, onNavigate }: { 
  stats: any, 
  project: Project, 
  serviceStats: any[],
  onNavigate: (tab: 'resumo' | 'servicos' | 'medicoes' | 'financeiro' | 'notas' | 'desembolso' | 'cronograma') => void
}) {
  const COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#8B5CF6'];

  const barData = serviceStats.filter(s => !s.isMacro).map(s => ({
    name: s.name,
    contratado: s.quantity,
    medido: s.measuredQty
  }));

  const scheduleStats = useMemo(() => {
    const today = new Date();
    const stats = {
      'Adiantada': 0,
      'Atrasada': 0,
      'No Prazo': 0,
      'Não Iniciada': 0,
      'Finalizada': 0
    };

    project.services.filter(s => !s.isMacro).forEach(service => {
      const start = service.startDate ? new Date(service.startDate) : null;
      const end = service.endDate ? new Date(service.endDate) : null;
      const progress = service.progress || 0;
      
      let expectedProgress = 0;
      let status: keyof typeof stats = 'Não Iniciada';
      
      if (start && end) {
        const totalDuration = end.getTime() - start.getTime();
        const elapsed = today.getTime() - start.getTime();
        
        if (elapsed < 0) {
          expectedProgress = 0;
        } else if (elapsed > totalDuration) {
          expectedProgress = 100;
        } else {
          expectedProgress = Math.round((elapsed / totalDuration) * 100);
        }

        if (progress >= 100) {
          status = 'Finalizada';
        } else if (progress === 0 && elapsed < 0) {
          status = 'Não Iniciada';
        } else if (progress > expectedProgress + 5) {
          status = 'Adiantada';
        } else if (progress < expectedProgress - 5) {
          status = 'Atrasada';
        } else {
          status = 'No Prazo';
        }
      }
      stats[status]++;
    });

    return Object.entries(stats).map(([name, value]) => ({ name, value }));
  }, [project.services]);

  const scheduleColors: Record<string, string> = {
    'Adiantada': '#3B82F6',
    'Atrasada': '#EF4444',
    'No Prazo': '#10B981',
    'Não Iniciada': '#9CA3AF',
    'Finalizada': '#6366F1'
  };

  const comparisonData = [
    { name: 'Total Obra', value: stats.totalValue, fill: '#3B82F6', tab: 'servicos' },
    { name: 'Medido', value: stats.totalMeasured, fill: '#10B981', tab: 'medicoes' },
    { name: 'Saldo', value: stats.balance, fill: '#F59E0B', tab: 'medicoes' },
    { name: 'Notas', value: stats.totalInvoices, fill: '#E11D48', tab: 'notas' },
    { name: 'Desembolso', value: stats.totalDisbursements, fill: '#6366F1', tab: 'desembolso' },
  ];

  const percentComparisonData = [
    { name: 'Físico', value: stats.percent, fill: '#3B82F6', tab: 'cronograma' },
    { name: 'Financeiro', value: stats.percentInvoiced, fill: '#10B981', tab: 'notas' },
    { name: 'Desembolso', value: stats.percentDisbursed, fill: '#F59E0B', tab: 'desembolso' },
  ];

  return (
    <div className="space-y-4">
      {/* Row 1: Stats - Compact */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-2">
        <StatCard label="Valor Total" value={stats.totalValue} type="currency" color="blue" onClick={() => onNavigate('servicos')} />
        <StatCard label="Total Medido" value={stats.totalMeasured} type="currency" color="green" onClick={() => onNavigate('medicoes')} />
        <StatCard label="Saldo" value={stats.balance} type="currency" color="amber" onClick={() => onNavigate('medicoes')} />
        <StatCard label="Notas" value={stats.totalInvoices} type="currency" color="rose" onClick={() => onNavigate('notas')} />
        <StatCard label="Desembolso" value={stats.totalDisbursements} type="currency" color="indigo" onClick={() => onNavigate('desembolso')} />
        <StatCard label="% Exec." value={stats.percent} type="percent" color="indigo" onClick={() => onNavigate('cronograma')} />
        <StatCard label="% Finan." value={stats.percentInvoiced} type="percent" color="emerald" onClick={() => onNavigate('notas')} />
        <StatCard label="% Desemb." value={stats.percentDisbursed} type="percent" color="amber" onClick={() => onNavigate('desembolso')} />
      </div>

      {/* Row 2: Main Comparison Charts - 2 columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Absolute Values Comparison */}
        <div 
          onClick={() => onNavigate('financeiro')}
          className={`bg-white p-4 rounded-xl border border-gray-200 shadow-sm transition-all cursor-pointer hover:border-blue-300`}
        >
          <h3 className="text-[10px] font-bold text-gray-800 mb-3 uppercase tracking-wider">Comparativo de Valores (R$)</h3>
          <div className="h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={8} />
                <YAxis fontSize={8} tickFormatter={(value) => `R$ ${value / 1000}k`} />
                <Tooltip 
                  formatter={(value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '10px' }}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Percentage Comparison */}
        <div 
          onClick={() => onNavigate('medicoes')}
          className={`bg-white p-4 rounded-xl border border-gray-200 shadow-sm transition-all cursor-pointer hover:border-blue-300`}
        >
          <h3 className="text-[10px] font-bold text-gray-800 mb-3 uppercase tracking-wider">Comparativo de Evolução (%)</h3>
          <div className="h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={percentComparisonData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={8} />
                <YAxis fontSize={8} domain={[0, 100]} tickFormatter={(value) => `${value}%`} />
                <Tooltip 
                  formatter={(value: number) => `${value.toFixed(1)}%`}
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '10px' }}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Service Analysis - 1 column */}
      <div className="grid grid-cols-1 gap-4">
        {/* Schedule Status Chart */}
        <div 
          onClick={() => onNavigate('cronograma')}
          className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-blue-300 transition-all"
        >
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-[10px] font-bold text-gray-800 uppercase tracking-wider">Status do Cronograma</h3>
            {scheduleStats.find(s => s.name === 'Atrasada')?.value! > 0 && (
              <div className="flex items-center gap-1 text-red-600 animate-pulse">
                <AlertTriangle className="w-3 h-3" />
                <span className="text-[10px] font-bold">PONTOS CRÍTICOS</span>
              </div>
            )}
          </div>
          <div className="h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={scheduleStats}
                margin={{ top: 5, right: 30, left: 40, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} />
                <XAxis type="number" hide />
                <YAxis dataKey="name" type="category" fontSize={8} width={60} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '10px' }}
                />
                <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                  {scheduleStats.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={scheduleColors[entry.name]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 4: Progress Bars - Compact */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div 
          onClick={() => onNavigate('cronograma')}
          className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-blue-300 transition-all"
        >
          <div className="flex justify-between items-center mb-2">
            <h3 className="text-xs font-bold text-gray-800">Progresso Físico</h3>
            <span className="text-xl font-black text-blue-700">{stats.percent.toFixed(1)}%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden border border-gray-200">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${stats.percent}%` }}
              transition={{ duration: 1, ease: "easeOut" }}
              className="bg-blue-600 h-full rounded-full shadow-inner"
            ></motion.div>
          </div>
        </div>

        <div 
          onClick={() => onNavigate('notas')}
          className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-blue-300 transition-all"
        >
          <div className="flex justify-between items-center mb-2">
            <h3 className="text-xs font-bold text-gray-800">Progresso Financeiro</h3>
            <span className="text-xl font-black text-emerald-700">{stats.percentInvoiced.toFixed(1)}%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden border border-gray-200">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${stats.percentInvoiced}%` }}
              transition={{ duration: 1, ease: "easeOut" }}
              className="bg-emerald-600 h-full rounded-full shadow-inner"
            ></motion.div>
          </div>
        </div>

        <div 
          onClick={() => onNavigate('desembolso')}
          className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-blue-300 transition-all"
        >
          <div className="flex justify-between items-center mb-2">
            <h3 className="text-xs font-bold text-gray-800">Progresso Desembolso</h3>
            <span className="text-xl font-black text-amber-700">{stats.percentDisbursed.toFixed(1)}%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden border border-gray-200">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${stats.percentDisbursed}%` }}
              transition={{ duration: 1, ease: "easeOut" }}
              className="bg-amber-600 h-full rounded-full shadow-inner"
            ></motion.div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabServicos({ services, onAdd, onDelete, onUpdate }: { 
  services: any[], 
  onAdd: (s: Service) => void,
  onDelete: (id: string) => void,
  onUpdate: (id: string, qty: number) => void
}) {
  const [showModal, setShowModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: '', unit: '', quantity: '', unitPrice: '' });
  const [isMacroForNew, setIsMacroForNew] = useState(false);
  const [parentIdForNew, setParentIdForNew] = useState<string | null>(null);

  const sortedServices = useMemo(() => {
    const macros = services.filter(s => s.isMacro);
    const itemsWithoutParent = services.filter(s => !s.isMacro && !s.parentId);
    
    let result: any[] = [];
    macros.forEach(macro => {
      result.push(macro);
      const children = services.filter(s => s.parentId === macro.id);
      result = [...result, ...children];
    });
    result = [...result, ...itemsWithoutParent];
    return result;
  }, [services]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newService: Service = {
      id: Math.random().toString(36).substr(2, 9),
      name: formData.name,
      unit: isMacroForNew ? '' : formData.unit,
      quantity: isMacroForNew ? 0 : Number(formData.quantity),
      unitPrice: isMacroForNew ? 0 : Number(formData.unitPrice),
      isMacro: isMacroForNew,
      parentId: parentIdForNew || undefined
    };
    onAdd(newService);
    setShowModal(false);
    setFormData({ name: '', unit: '', quantity: '', unitPrice: '' });
    setIsMacroForNew(false);
    setParentIdForNew(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-bold">Planilha de Serviços</h3>
        <div className="flex gap-2">
          <button 
            onClick={() => {
              setIsMacroForNew(true);
              setParentIdForNew(null);
              setShowModal(true);
            }}
            className="bg-gray-200 text-black px-3 py-1.5 rounded-lg flex items-center gap-2 text-sm hover:bg-gray-300"
          >
            <Folder className="w-4 h-4" /> Novo Item Macro
          </button>
          <button 
            onClick={() => {
              setIsMacroForNew(false);
              setParentIdForNew(null);
              setShowModal(true);
            }}
            className="bg-blue-700 text-black px-3 py-1.5 rounded-lg flex items-center gap-2 text-sm hover:bg-blue-800"
          >
            <Plus className="w-4 h-4" /> Adicionar Serviço
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto shadow-sm">
        <table className="w-full text-left text-sm min-w-[900px] text-black">
          <thead className="bg-gray-50 border-b text-black">
            <tr>
              <th className="px-4 py-3 font-semibold">Nome</th>
              <th className="px-4 py-3 font-semibold">Unid.</th>
              <th className="px-4 py-3 font-semibold text-right">Qtd Contratada</th>
              <th className="px-4 py-3 font-semibold text-right">Valor Unit.</th>
              <th className="px-4 py-3 font-semibold text-right">Total</th>
              <th className="px-4 py-3 font-semibold text-right">Qtd Medida</th>
              <th className="px-4 py-3 font-semibold text-right">Saldo</th>
              <th className="px-4 py-3 font-semibold text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {sortedServices.map(s => (
              <tr key={s.id} className={cn("border-b border-gray-100", s.isMacro ? "bg-gray-100 font-bold" : "hover:bg-gray-50", s.parentId ? "pl-8" : "")}>
                <td className="px-4 py-3 text-black">
                  <div className={cn("flex items-center gap-2", s.parentId ? "ml-6" : "")}>
                    {s.isMacro && <Folder className="w-4 h-4 text-blue-600" />}
                    {s.name}
                  </div>
                </td>
                <td className="px-4 py-3 text-black">{!s.isMacro && s.unit}</td>
                <td className="px-4 py-3 text-right text-black">
                  {!s.isMacro && (
                    <EditableQuantity 
                      value={s.quantity} 
                      onSave={(qty) => onUpdate(s.id, qty)} 
                    />
                  )}
                </td>
                <td className="px-4 py-3 text-right text-black">
                  {!s.isMacro && s.unitPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </td>
                <td className="px-4 py-3 text-right font-semibold text-black">
                  {s.totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </td>
                <td className="px-4 py-3 text-right text-blue-600 font-medium">
                  {s.isMacro ? s.measuredValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : s.measuredQty}
                </td>
                <td className={cn("px-4 py-3 text-right font-bold", s.balance < 0 ? "text-red-600" : "text-black")}>
                  {s.isMacro ? (s.totalValue - s.measuredValue).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : s.balance}
                </td>
                <td className="px-4 py-3 text-center">
                  <div className="flex items-center justify-center gap-2">
                    {s.isMacro && (
                      <button 
                        onClick={() => {
                          setParentIdForNew(s.id);
                          setIsMacroForNew(false);
                          setShowModal(true);
                        }}
                        className="text-blue-600 hover:text-blue-800 p-1"
                        title="Adicionar Subitem"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                    <button 
                      onClick={() => setConfirmDeleteId(s.id)} 
                      className="text-red-500 hover:text-red-700 p-1"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-md relative text-black">
            <button 
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">
              {isMacroForNew ? 'Novo Item Macro' : parentIdForNew ? 'Novo Subitem' : 'Novo Serviço'}
            </h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <input placeholder="Nome" required className="w-full p-2 border rounded" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
              {!isMacroForNew && (
                <>
                  <input placeholder="Unidade (ex: m², un, kg)" required className="w-full p-2 border rounded" value={formData.unit} onChange={e => setFormData({...formData, unit: e.target.value})} />
                  <input type="number" step="0.01" placeholder="Quantidade" required className="w-full p-2 border rounded" value={formData.quantity} onChange={e => setFormData({...formData, quantity: e.target.value})} />
                  <input type="number" step="0.01" placeholder="Valor Unitário" required className="w-full p-2 border rounded" value={formData.unitPrice} onChange={e => setFormData({...formData, unitPrice: e.target.value})} />
                </>
              )}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => {
                  setShowModal(false);
                  setIsMacroForNew(false);
                  setParentIdForNew(null);
                }} className="flex-1 py-2 border rounded">Cancelar</button>
                <button type="submit" className="flex-1 py-2 bg-blue-700 text-black rounded font-bold">Adicionar</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-sm text-center text-black">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold mb-2">Confirmar Exclusão</h3>
            <p className="text-gray-600 mb-6">
              Deseja realmente excluir este serviço? Todas as medições vinculadas a ele também serão removidas permanentemente.
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold hover:bg-gray-50 transition-colors"
              >
                Não, manter
              </button>
              <button 
                onClick={() => {
                  onDelete(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Sim, excluir
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function TabMedicoes({ project, serviceStats, onAddMeasurement, onDeleteMeasurement, onUpdateMeasurement, onAddPeriod, onDeletePeriod }: { 
  project: Project, 
  serviceStats: any[],
  onAddMeasurement: (m: Measurement) => void,
  onDeleteMeasurement: (id: string) => void,
  onUpdateMeasurement: (id: string, qty: number) => void,
  onAddPeriod: (p: MeasurementPeriod) => void,
  onDeletePeriod: (id: string) => void
}) {
  const periods = project.measurementPeriods || [];
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(
    periods.length > 0 ? periods[periods.length - 1].id : null
  );
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [showMeasurementModal, setShowMeasurementModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string, type: 'period' | 'measurement' } | null>(null);
  const [formData, setFormData] = useState({ serviceId: '', date: '', quantity: '' });
  const [periodDate, setPeriodDate] = useState(new Date().toISOString().split('T')[0]);
  const [periodNumber, setPeriodNumber] = useState((periods.length + 1).toString());
  const [error, setError] = useState('');

  const selectedPeriod = periods.find(p => p.id === selectedPeriodId);
  const selectedService = serviceStats.find(s => s.id === formData.serviceId);
  const periodMeasurements = project.measurements.filter(m => m.periodId === selectedPeriodId);

  const handleAddPeriod = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(periodNumber);
    if (isNaN(num) || num <= 0) {
      setError("O número da medição deve ser um valor positivo.");
      return;
    }
    const newPeriod: MeasurementPeriod = {
      id: Math.random().toString(36).substr(2, 9),
      number: num,
      date: periodDate
    };
    onAddPeriod(newPeriod);
    setSelectedPeriodId(newPeriod.id);
    setShowPeriodModal(false);
    setPeriodNumber((periods.length + 2).toString());
    setError('');
  };

  const handleAddMeasurement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService || !selectedPeriodId) return;

    const qty = Number(formData.quantity);
    
    if (qty <= 0) {
      setError("A quantidade deve ser maior que zero.");
      return;
    }

    if (qty > selectedService.balance) {
      setError(`Quantidade excede o saldo disponível (${selectedService.balance} ${selectedService.unit})`);
      return;
    }

    const newMeasurement: Measurement = {
      id: Math.random().toString(36).substr(2, 9),
      serviceId: formData.serviceId,
      periodId: selectedPeriodId,
      date: formData.date || selectedPeriod?.date || new Date().toISOString().split('T')[0],
      quantity: qty
    };
    onAddMeasurement(newMeasurement);
    setShowMeasurementModal(false);
    setFormData({ serviceId: '', date: '', quantity: '' });
    setError('');
  };

  const generatePDF = () => {
    if (!selectedPeriod) return;

    const doc = new jsPDF();
    const dateStr = new Date(selectedPeriod.date).toLocaleDateString('pt-BR');

    // Header - More prominent for the project info
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.text(`Relatório de Medição: ${selectedPeriod.number}ª Medição`, 14, 20);
    
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(`Obra: ${project.name}`, 14, 30);
    doc.text(`Data de Referência: ${dateStr}`, 14, 37);

    const tableData = periodMeasurements.map(m => {
      const service = project.services.find(s => s.id === m.serviceId);
      const stats = serviceStats.find(s => s.id === m.serviceId);
      const partialValue = m.quantity * (service?.unitPrice || 0);
      
      return [
        service?.name || '',
        `${m.quantity} ${service?.unit || ''}`,
        (service?.unitPrice || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
        partialValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
        `${stats?.balance || 0} ${service?.unit || ''}`
      ];
    });

    const totalMeasured = periodMeasurements.reduce((sum, m) => {
      const service = project.services.find(s => s.id === m.serviceId);
      return sum + (m.quantity * (service?.unitPrice || 0));
    }, 0);

    autoTable(doc, {
      startY: 45,
      head: [['Serviço', 'Qtd Executada', 'Valor Unit.', 'Valor Parcial', 'Saldo a Medir']],
      body: tableData,
      foot: [['', '', 'TOTAL MEDIDO', totalMeasured.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), '']],
      theme: 'striped',
      headStyles: { fillColor: [29, 78, 216] }, // blue-700
      footStyles: { fillColor: [243, 244, 246], textColor: [0, 0, 0], fontStyle: 'bold' },
      didDrawPage: (data) => {
        // Footer - Discrete app name
        const pageSize = doc.internal.pageSize;
        const pageWidth = pageSize.width ? pageSize.width : pageSize.getWidth();
        const pageHeight = pageSize.height ? pageSize.height : pageSize.getHeight();
        
        doc.setFontSize(8);
        doc.setTextColor(180);
        doc.text('VKPlan - Gestão de Obras', 14, pageHeight - 10);
        
        // Page number
        const pageCount = doc.getNumberOfPages();
        const str = "Página " + pageCount;
        doc.text(str, pageWidth - 25, pageHeight - 10);
      }
    });

    const fileName = `medicao_${selectedPeriod.number}_${(project.name || 'obra').replace(/\s+/g, '_').toLowerCase()}.pdf`;
    doc.save(fileName);
  };

  return (
    <div className="space-y-6">
      {/* Periods Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide">
        {periods.map(p => (
          <button
            key={p.id}
            onClick={() => setSelectedPeriodId(p.id)}
            className={cn(
              "px-4 py-2 rounded-lg text-sm font-bold transition-all whitespace-nowrap flex items-center gap-2",
              selectedPeriodId === p.id 
                ? "bg-blue-700 text-black shadow-md" 
                : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
            )}
          >
            {p.number}ª Medição
            {selectedPeriodId === p.id && (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete({ id: p.id, type: 'period' });
                }}
                className="hover:text-red-200"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </button>
        ))}
        <button 
          onClick={() => setShowPeriodModal(true)}
          className="px-4 py-2 rounded-lg text-sm font-bold bg-gray-100 text-gray-600 hover:bg-gray-200 border border-dashed border-gray-300 flex items-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Nova Medição
        </button>
      </div>

      {selectedPeriod ? (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-blue-50 p-4 rounded-xl border border-blue-100">
            <div>
              <h3 className="text-lg font-bold text-blue-900">{selectedPeriod.number}ª Medição</h3>
              <p className="text-sm text-blue-700">Data de referência: {new Date(selectedPeriod.date).toLocaleDateString('pt-BR')}</p>
            </div>
            <div className="flex gap-2">
              <button 
                onClick={generatePDF}
                className="bg-white border border-blue-700 text-blue-700 px-4 py-2 rounded-lg flex items-center gap-2 text-sm font-bold hover:bg-blue-50 transition-colors"
              >
                <FileText className="w-4 h-4" /> Gerar PDF
              </button>
              <button 
                onClick={() => setShowMeasurementModal(true)}
                className="bg-blue-700 text-black px-4 py-2 rounded-lg flex items-center gap-2 text-sm font-bold hover:bg-blue-800 transition-colors"
              >
                <Plus className="w-4 h-4" /> Lançar Serviço
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-left text-sm min-w-[800px]">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-4 py-3 font-semibold">Serviço</th>
                  <th className="px-4 py-3 font-semibold text-right">Qtd Executada</th>
                  <th className="px-4 py-3 font-semibold text-right">Valor Unit.</th>
                  <th className="px-4 py-3 font-semibold text-right">Valor Medição</th>
                  <th className="px-4 py-3 font-semibold text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {periodMeasurements.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-400 italic">Nenhum serviço medido neste período.</td>
                  </tr>
                ) : (
                  <>
                    {periodMeasurements.map(m => {
                      const service = project.services.find(s => s.id === m.serviceId);
                      return (
                        <tr key={m.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-medium">{service?.name}</td>
                          <td className="px-4 py-3 text-right">
                            <EditableQuantity 
                              value={m.quantity} 
                              onSave={(qty) => onUpdateMeasurement(m.id, qty)} 
                              unit={service?.unit}
                            />
                          </td>
                          <td className="px-4 py-3 text-right">{(service?.unitPrice || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                          <td className="px-4 py-3 text-right font-bold text-green-700">
                            {(m.quantity * (service?.unitPrice || 0)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button 
                              onClick={() => setConfirmDelete({ id: m.id, type: 'measurement' })} 
                              className="text-red-500 hover:text-red-700 p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-gray-50 font-bold">
                      <td colSpan={3} className="px-4 py-3 text-right text-gray-600 uppercase text-xs tracking-wider">Total Medido no Período</td>
                      <td className="px-4 py-3 text-right text-blue-900 text-lg">
                        {periodMeasurements.reduce((sum, m) => {
                          const service = project.services.find(s => s.id === m.serviceId);
                          return sum + (m.quantity * (service?.unitPrice || 0));
                        }, 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </td>
                      <td></td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl p-12 text-center">
          <div className="bg-white w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm">
            <ClipboardList className="w-8 h-8 text-gray-300" />
          </div>
          <h3 className="text-lg font-bold text-gray-800 mb-2">Nenhuma Medição Criada</h3>
          <p className="text-gray-500 max-w-xs mx-auto mb-6">Comece criando o período da medição (ex: 1ª Medição) para depois lançar os serviços executados.</p>
          <button 
            onClick={() => setShowPeriodModal(true)}
            className="bg-blue-700 text-black px-6 py-2 rounded-xl font-bold hover:bg-blue-800 transition-all"
          >
            Criar 1ª Medição
          </button>
        </div>
      )}

      {/* Period Modal */}
      {showPeriodModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-md relative">
            <button onClick={() => setShowPeriodModal(false)} className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full">
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Criar Nova Medição</h3>
            <form onSubmit={handleAddPeriod} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Número da Medição</label>
                <input 
                  type="number" 
                  required 
                  className="w-full p-2 border rounded text-black" 
                  value={periodNumber} 
                  onChange={e => setPeriodNumber(e.target.value)} 
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data de Referência</label>
                <input type="date" required className="w-full p-2 border rounded text-black" value={periodDate} onChange={e => setPeriodDate(e.target.value)} />
              </div>

              {error && (
                <div className="flex items-center gap-2 text-red-600 bg-red-50 p-3 rounded-lg text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowPeriodModal(false)} className="flex-1 py-2 border rounded text-black">Cancelar</button>
                <button type="submit" className="flex-1 py-2 bg-blue-700 text-black rounded font-bold">Criar Medição</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Measurement Modal */}
      {showMeasurementModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-md relative text-black">
            <button onClick={() => setShowMeasurementModal(false)} className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full">
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Lançar Serviço na {selectedPeriod?.number}ª Medição</h3>
            <form onSubmit={handleAddMeasurement} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Serviço</label>
                <select 
                  required 
                  className="w-full p-2 border rounded outline-none" 
                  value={formData.serviceId} 
                  onChange={e => { setFormData({...formData, serviceId: e.target.value}); setError(''); }}
                >
                  <option value="">Selecione um serviço</option>
                  {serviceStats.filter(s => !s.isMacro).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Saldo: {s.balance} {s.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Quantidade</label>
                <input type="number" step="0.01" required className="w-full p-2 border rounded" value={formData.quantity} onChange={e => setFormData({...formData, quantity: e.target.value})} />
                {selectedService && (
                  <p className="text-xs text-gray-500 mt-1">Valor unitário: {selectedService.unitPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</p>
                )}
              </div>
              
              {error && (
                <div className="flex items-center gap-2 text-red-600 bg-red-50 p-3 rounded-lg text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowMeasurementModal(false)} className="flex-1 py-2 border rounded">Cancelar</button>
                <button type="submit" className="flex-1 py-2 bg-blue-700 text-black rounded font-bold">Salvar Lançamento</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-sm text-center text-black">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold mb-2">Confirmar Exclusão</h3>
            <p className="text-gray-600 mb-6">
              {confirmDelete.type === 'period' 
                ? 'Deseja realmente excluir esta medição e TODOS os seus lançamentos? Esta ação não pode ser desfeita.'
                : 'Deseja realmente excluir este lançamento de serviço?'}
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setConfirmDelete(null)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold hover:bg-gray-50 transition-colors"
              >
                Não, manter
              </button>
              <button 
                onClick={() => {
                  if (confirmDelete.type === 'period') {
                    onDeletePeriod(confirmDelete.id);
                    if (selectedPeriodId === confirmDelete.id) setSelectedPeriodId(null);
                  } else {
                    onDeleteMeasurement(confirmDelete.id);
                  }
                  setConfirmDelete(null);
                }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Sim, excluir
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function TabFinanceiro({ project, stats }: { project: Project, stats: any }) {
  const pieData = [
    { name: 'Medido', value: stats.totalMeasured, color: '#1d4ed8' }, // blue-700
    { name: 'Saldo', value: stats.balance, color: '#e5e7eb' }, // gray-200
  ];

  const timelineData = useMemo(() => {
    const data: Record<string, number> = {};
    project.measurements.forEach(m => {
      const date = new Date(m.date);
      const monthYear = `${date.getMonth() + 1}/${date.getFullYear()}`;
      const service = project.services.find(s => s.id === m.serviceId);
      const value = m.quantity * (service?.unitPrice || 0);
      data[monthYear] = (data[monthYear] || 0) + value;
    });
    return Object.entries(data)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => {
        const [mA, yA] = a.name.split('/').map(Number);
        const [mB, yB] = b.name.split('/').map(Number);
        return yA !== yB ? yA - yB : mA - mB;
      });
  }, [project.measurements, project.services]);

  return (
    <div className="space-y-6">
      {/* Top Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Total Contratado" value={stats.totalValue} type="currency" color="blue" />
        <StatCard label="Total Medido" value={stats.totalMeasured} type="currency" color="green" />
        <StatCard label="Saldo a Medir" value={stats.balance} type="currency" color="amber" />
        <StatCard label="Total em Notas" value={stats.totalInvoices} type="currency" color="rose" />
        <StatCard label="Total Desembolsado" value={stats.totalDisbursements} type="currency" color="indigo" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Progress Chart */}
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <h3 className="text-sm font-bold text-gray-800 mb-4 uppercase tracking-wider">Progresso Financeiro</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {pieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip 
                  formatter={(value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                />
                <Legend verticalAlign="bottom" height={36}/>
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 text-center">
            <p className="text-2xl font-black text-blue-700">
              {((stats.totalMeasured / stats.totalValue) * 100 || 0).toFixed(1)}%
            </p>
            <p className="text-xs text-gray-500 font-bold uppercase">Medição Total</p>
          </div>
        </div>

        {/* Timeline Chart */}
        <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <h3 className="text-sm font-bold text-gray-800 mb-4 uppercase tracking-wider">Evolução de Medições (Mensal)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timelineData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                <XAxis 
                  dataKey="name" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fontWeight: 600, fill: '#9ca3af' }}
                />
                <YAxis 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fontWeight: 600, fill: '#9ca3af' }}
                  tickFormatter={(value) => `R$ ${value >= 1000 ? (value/1000).toFixed(0) + 'k' : value}`}
                />
                <Tooltip 
                  cursor={{ fill: '#f9fafb' }}
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  formatter={(value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                />
                <Bar dataKey="value" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {/* Detailed Summary Table */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="bg-gray-50 px-6 py-4 border-b">
            <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Resumo por Categoria</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-6 py-3 font-bold text-gray-500 uppercase">Serviço</th>
                  <th className="px-6 py-3 font-bold text-gray-500 uppercase text-right">Contratado</th>
                  <th className="px-6 py-3 font-bold text-gray-500 uppercase text-right">Medido</th>
                  <th className="px-6 py-3 font-bold text-gray-500 uppercase text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {project.services.filter(s => s.isMacro).map(macro => {
                  const children = project.services.filter(s => s.parentId === macro.id);
                  const totalValue = children.reduce((sum, c) => sum + (c.quantity * c.unitPrice), 0);
                  const measuredValue = children.reduce((sum, c) => {
                    const qty = project.measurements.filter(m => m.serviceId === c.id).reduce((s, m) => s + m.quantity, 0);
                    return sum + (qty * c.unitPrice);
                  }, 0);
                  const balance = totalValue - measuredValue;

                  return (
                    <tr key={macro.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 font-bold text-gray-800">{macro.name}</td>
                      <td className="px-6 py-4 text-right">{totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td className="px-6 py-4 text-right text-blue-600 font-bold">{measuredValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td className="px-6 py-4 text-right text-amber-600">{balance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                    </tr>
                  );
                })}
                {/* Services without parent (not in a macro) */}
                {project.services.filter(s => !s.isMacro && !s.parentId).map(s => {
                  const totalValue = s.quantity * s.unitPrice;
                  const measuredValue = project.measurements.filter(m => m.serviceId === s.id).reduce((sum, m) => sum + (m.quantity * s.unitPrice), 0);
                  const balance = totalValue - measuredValue;

                  return (
                    <tr key={s.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 font-bold text-gray-800">{s.name}</td>
                      <td className="px-6 py-4 text-right">{totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td className="px-6 py-4 text-right text-blue-600 font-bold">{measuredValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td className="px-6 py-4 text-right text-amber-600">{balance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-gray-50 font-black">
                <tr>
                  <td className="px-6 py-4 text-gray-800">TOTAL</td>
                  <td className="px-6 py-4 text-right">{stats.totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                  <td className="px-6 py-4 text-right text-blue-700">{stats.totalMeasured.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                  <td className="px-6 py-4 text-right text-amber-700">{stats.balance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- UI Helpers ---

function EditableQuantity({ value, onSave, unit }: { value: number, onSave: (val: number) => void, unit?: string }) {
  const [isEditing, setIsEditing] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [tempValue, setTempValue] = useState(value.toString());

  const handleSave = () => {
    const num = Number(tempValue);
    if (isNaN(num) || num <= 0) {
      alert("Por favor, insira uma quantidade válida maior que zero.");
      return;
    }
    setShowConfirm(true);
  };

  const confirmSave = () => {
    onSave(Number(tempValue));
    setIsEditing(false);
    setShowConfirm(false);
  };

  if (isEditing) {
    return (
      <div className="flex items-center justify-end gap-1">
        <input 
          type="number" 
          step="0.01"
          className="w-20 p-1 border rounded text-right text-sm outline-none focus:border-blue-500"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
            if (e.key === 'Escape') setIsEditing(false);
          }}
        />
        <button onClick={handleSave} className="p-1 text-green-600 hover:bg-green-50 rounded">
          <Check className="w-4 h-4" />
        </button>
        <button onClick={() => setIsEditing(false)} className="p-1 text-red-600 hover:bg-red-50 rounded">
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div 
      className="cursor-pointer hover:bg-gray-100 p-1 rounded transition-colors text-right flex items-center justify-end gap-2 group"
      onClick={() => setIsEditing(true)}
    >
      <span>{value} {unit}</span>
      <Edit2 className="w-3 h-3 text-gray-400 opacity-0 group-hover:opacity-100" />

      {showConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-sm text-center text-black shadow-2xl">
            <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-blue-600" />
            </div>
            <h3 className="text-xl font-bold mb-2">Confirmar Alteração</h3>
            <p className="text-gray-600 mb-6">
              Deseja confirmar a alteração da quantidade de {value} para {tempValue}?
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setShowConfirm(false)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={confirmSave}
                className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-colors shadow-lg shadow-blue-200"
              >
                Confirmar
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: Status }) {
  const colors = {
    'Em Execução': 'bg-green-100 text-green-700 border-green-200',
    'Pausada': 'bg-amber-100 text-amber-700 border-amber-200',
    'Finalizada': 'bg-gray-100 text-gray-700 border-gray-200'
  };
  return (
    <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold border", colors[status])}>
      {status}
    </span>
  );
}

function TabNotasFiscais({ project, onAdd, onDelete }: { 
  project: Project, 
  onAdd: (inv: Invoice) => void, 
  onDelete: (id: string) => void 
}) {
  const [showModal, setShowModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    number: '',
    date: new Date().toISOString().split('T')[0],
    value: '',
    fileName: '',
    fileData: '',
    natureza: 'Obra civil'
  });
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type !== 'application/pdf') {
        alert('Por favor, anexe apenas arquivos PDF.');
        return;
      }
      setIsUploading(true);
      const reader = new FileReader();
      reader.onload = (event) => {
        setFormData({
          ...formData,
          fileName: file.name,
          fileData: event.target?.result as string
        });
        setIsUploading(false);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newInvoice: Invoice = {
      id: Math.random().toString(36).substr(2, 9),
      number: formData.number,
      date: formData.date,
      value: Number(formData.value),
      fileName: formData.fileName,
      fileData: formData.fileData,
      natureza: formData.natureza
    };
    onAdd(newInvoice);
    setShowModal(false);
    setFormData({ number: '', date: new Date().toISOString().split('T')[0], value: '', fileName: '', fileData: '', natureza: 'Obra civil' });
  };

  const generateReport = () => {
    const doc = new jsPDF();
    
    doc.setFontSize(18);
    doc.text('Relatório de Notas Fiscais por Natureza', 14, 22);
    
    doc.setFontSize(12);
    doc.text(`Projeto: ${project.name}`, 14, 32);
    doc.text(`Data de Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, 40);

    const invoices = project.invoices || [];
    
    // Group and sum by nature
    const totalsByNature: Record<string, number> = {
      'Obra civil': 0,
      'Instalações': 0,
      'Maquinas e Equipamentos': 0,
      'Moveis': 0,
      'Não especificado': 0
    };

    invoices.forEach(inv => {
      const nat = inv.natureza || 'Não especificado';
      if (totalsByNature[nat] !== undefined) {
        totalsByNature[nat] += inv.value;
      } else {
        totalsByNature['Não especificado'] += inv.value;
      }
    });

    const summaryData = Object.entries(totalsByNature)
      .filter(([_, value]) => value > 0)
      .map(([nature, value]) => [
        nature,
        value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
      ]);

    autoTable(doc, {
      startY: 50,
      head: [['Natureza', 'Total Gasto']],
      body: summaryData,
      theme: 'grid',
      headStyles: { fillColor: [29, 78, 216] } // blue-700
    });

    const detailedData = invoices.map(inv => [
      inv.number,
      new Date(inv.date).toLocaleDateString('pt-BR'),
      inv.natureza || 'Não especificado',
      inv.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    ]);

    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 15,
      head: [['Número', 'Data', 'Natureza', 'Valor']],
      body: detailedData,
      theme: 'striped',
      headStyles: { fillColor: [75, 85, 99] } // gray-600
    });

    doc.save(`Relatorio_Notas_${project.name.replace(/\s+/g, '_')}.pdf`);
  };

  const viewPdf = (fileData: string) => {
    const newWindow = window.open();
    if (newWindow) {
      newWindow.document.write(
        `<iframe src="${fileData}" frameborder="0" style="border:0; top:0px; left:0px; bottom:0px; right:0px; width:100%; height:100%;" allowfullscreen></iframe>`
      );
    }
  };

  const invoices = project.invoices || [];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-xl font-bold text-gray-800">Notas Fiscais</h3>
        <div className="flex gap-2">
          <button 
            onClick={generateReport}
            className="bg-gray-100 text-gray-800 px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-gray-200 transition-colors shadow-sm border border-gray-300"
          >
            <FileText className="w-5 h-5" />
            Gerar Relatório
          </button>
          <button 
            onClick={() => setShowModal(true)}
            className="bg-blue-700 text-black px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-blue-800 transition-colors shadow-md"
          >
            <Plus className="w-5 h-5" />
            Anexar Nota
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-b text-black">
            <tr>
              <th className="px-4 py-3 font-semibold">Número</th>
              <th className="px-4 py-3 font-semibold">Data</th>
              <th className="px-4 py-3 font-semibold">Natureza</th>
              <th className="px-4 py-3 font-semibold">Arquivo</th>
              <th className="px-4 py-3 font-semibold text-right">Valor</th>
              <th className="px-4 py-3 font-semibold text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {invoices.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500 italic">Nenhuma nota fiscal anexada.</td>
              </tr>
            ) : (
              invoices.map(inv => (
                <tr key={inv.id} className="hover:bg-gray-50 border-b border-gray-100">
                  <td className="px-4 py-3 font-medium text-black">{inv.number}</td>
                  <td className="px-4 py-3 text-black">{new Date(inv.date).toLocaleDateString('pt-BR')}</td>
                  <td className="px-4 py-3 text-black">
                    <span className="bg-gray-100 text-gray-700 px-2 py-1 rounded text-xs font-semibold">
                      {inv.natureza || 'Não especificado'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-black">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-red-500" />
                      <span className="text-gray-700 truncate max-w-[150px]">{inv.fileName}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-black">
                    {inv.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      {inv.fileData && (
                        <button 
                          onClick={() => viewPdf(inv.fileData!)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Visualizar PDF"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button 
                        onClick={() => setConfirmDeleteId(inv.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Excluir"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-md relative">
            <button 
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Anexar Nota Fiscal</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Número da Nota</label>
                <input required className="w-full p-2 border rounded text-black" value={formData.number} onChange={e => setFormData({...formData, number: e.target.value})} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data de Emissão</label>
                <input type="date" required className="w-full p-2 border rounded text-black" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Natureza</label>
                <select 
                  required 
                  className="w-full p-2 border rounded text-black bg-white" 
                  value={formData.natureza} 
                  onChange={e => setFormData({...formData, natureza: e.target.value})}
                >
                  <option value="Obra civil">Obra civil</option>
                  <option value="Instalações">Instalações</option>
                  <option value="Maquinas e Equipamentos">Máquinas e Equipamentos</option>
                  <option value="Moveis">Móveis</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Valor da Nota</label>
                <input type="number" step="0.01" required className="w-full p-2 border rounded text-black" value={formData.value} onChange={e => setFormData({...formData, value: e.target.value})} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Arquivo PDF</label>
                <div className="relative border-2 border-dashed border-gray-300 rounded-lg p-4 hover:border-blue-500 transition-colors">
                  <input 
                    type="file" 
                    accept=".pdf" 
                    onChange={handleFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Upload className="w-8 h-8 text-gray-400" />
                    <span className="text-sm text-gray-500">
                      {isUploading ? 'Lendo arquivo...' : formData.fileName || 'Clique ou arraste o PDF aqui'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-2 border rounded text-black">Cancelar</button>
                <button 
                  type="submit" 
                  disabled={isUploading}
                  className={cn(
                    "flex-1 py-2 rounded font-bold transition-colors",
                    isUploading 
                      ? "bg-gray-300 text-gray-500 cursor-not-allowed" 
                      : "bg-blue-700 text-black hover:bg-blue-800"
                  )}
                >
                  Salvar Nota
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-sm text-center text-black">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold mb-2">Confirmar Exclusão</h3>
            <p className="text-gray-600 mb-6">
              Deseja realmente excluir esta nota fiscal? Esta ação não pode ser desfeita.
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold hover:bg-gray-50 transition-colors"
              >
                Não, manter
              </button>
              <button 
                onClick={() => {
                  onDelete(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Sim, excluir
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function TabDesembolso({ project, onAdd, onDelete }: { 
  project: Project, 
  onAdd: (d: Disbursement) => void, 
  onDelete: (id: string) => void 
}) {
  const [showModal, setShowModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    value: '',
    type: 'Obra Civil' as DisbursementType,
    description: ''
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newDisbursement: Disbursement = {
      id: Math.random().toString(36).substr(2, 9),
      date: formData.date,
      value: Number(formData.value),
      type: formData.type,
      description: formData.description
    };
    onAdd(newDisbursement);
    setShowModal(false);
    setFormData({ date: new Date().toISOString().split('T')[0], value: '', type: 'Obra Civil', description: '' });
  };

  const disbursements = project.disbursements || [];

  const totalsByType = disbursements.reduce((acc, d) => {
    acc[d.type] = (acc[d.type] || 0) + d.value;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-xl font-bold text-gray-800">Desembolso Financiamento</h3>
        <button 
          onClick={() => setShowModal(true)}
          className="bg-blue-700 text-black px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-blue-800 transition-colors shadow-md"
        >
          <Plus className="w-5 h-5" />
          Novo Desembolso
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Obra Civil</p>
          <p className="text-xl font-black text-blue-700">
            {(totalsByType['Obra Civil'] || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Instalações</p>
          <p className="text-xl font-black text-emerald-700">
            {(totalsByType['Instalações'] || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <p className="text-xs font-bold text-gray-500 uppercase mb-1">Equipamento</p>
          <p className="text-xl font-black text-amber-700">
            {(totalsByType['Equipamento'] || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-b text-black">
            <tr>
              <th className="px-4 py-3 font-semibold">Data</th>
              <th className="px-4 py-3 font-semibold">Tipo</th>
              <th className="px-4 py-3 font-semibold">Descrição</th>
              <th className="px-4 py-3 font-semibold text-right">Valor</th>
              <th className="px-4 py-3 font-semibold text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {disbursements.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500 italic">Nenhum desembolso registrado.</td>
              </tr>
            ) : (
              disbursements.map(d => (
                <tr key={d.id} className="hover:bg-gray-50 border-b border-gray-100">
                  <td className="px-4 py-3 text-black">{new Date(d.date).toLocaleDateString('pt-BR')}</td>
                  <td className="px-4 py-3">
                    <span className={cn(
                      "px-2 py-1 rounded-full text-[10px] font-bold uppercase",
                      d.type === 'Obra Civil' ? "bg-blue-100 text-blue-700" :
                      d.type === 'Instalações' ? "bg-emerald-100 text-emerald-700" :
                      "bg-amber-100 text-amber-700"
                    )}>
                      {d.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-black">{d.description}</td>
                  <td className="px-4 py-3 text-right font-semibold text-black">
                    {d.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button 
                      onClick={() => onDelete(d.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-md relative">
            <button 
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <h3 className="text-xl font-bold mb-4">Registrar Desembolso</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data</label>
                <input type="date" required className="w-full p-2 border rounded text-black" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Tipo de Pagamento</label>
                <select 
                  className="w-full p-2 border rounded text-black" 
                  value={formData.type} 
                  onChange={e => setFormData({...formData, type: e.target.value as DisbursementType})}
                >
                  <option value="Obra Civil">Obra Civil</option>
                  <option value="Instalações">Instalações</option>
                  <option value="Equipamento">Equipamento</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Valor</label>
                <input type="number" step="0.01" required className="w-full p-2 border rounded text-black" value={formData.value} onChange={e => setFormData({...formData, value: e.target.value})} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Descrição</label>
                <textarea className="w-full p-2 border rounded text-black" value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-2 border rounded text-black">Cancelar</button>
                <button type="submit" className="flex-1 py-2 bg-blue-700 text-black rounded font-bold">Salvar</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="bg-white rounded-xl p-6 w-full max-w-sm text-center text-black">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold mb-2">Confirmar Exclusão</h3>
            <p className="text-gray-600 mb-6">
              Deseja realmente excluir este registro de desembolso?
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold hover:bg-gray-50 transition-colors"
              >
                Não, manter
              </button>
              <button 
                onClick={() => {
                  onDelete(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Sim, excluir
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function TabCronograma({ project, onUpdateService }: { 
  project: Project, 
  onUpdateService: (id: string, updates: Partial<Service>) => void 
}) {
  const today = new Date();
  
  const servicesWithStatus = useMemo(() => {
    return project.services.filter(s => !s.isMacro).map(service => {
      const start = service.startDate ? new Date(service.startDate) : null;
      const end = service.endDate ? new Date(service.endDate) : null;
      const progress = service.progress || 0;
      
      let expectedProgress = 0;
      let status: 'Adiantada' | 'Atrasada' | 'No Prazo' | 'Não Iniciada' | 'Finalizada' = 'Não Iniciada';
      
      if (start && end) {
        const totalDuration = end.getTime() - start.getTime();
        const elapsed = today.getTime() - start.getTime();
        
        if (elapsed < 0) {
          expectedProgress = 0;
        } else if (elapsed > totalDuration) {
          expectedProgress = 100;
        } else {
          expectedProgress = Math.round((elapsed / totalDuration) * 100);
        }

        if (progress >= 100) {
          status = 'Finalizada';
        } else if (progress === 0 && elapsed < 0) {
          status = 'Não Iniciada';
        } else if (progress > expectedProgress + 5) {
          status = 'Adiantada';
        } else if (progress < expectedProgress - 5) {
          status = 'Atrasada';
        } else {
          status = 'No Prazo';
        }
      }
      
      return { ...service, expectedProgress, status };
    });
  }, [project.services]);

  // Gantt Chart Calculations
  const timelineRange = useMemo(() => {
    const dates = project.services
      .filter(s => !s.isMacro)
      .flatMap(s => [s.startDate, s.endDate])
      .filter(Boolean)
      .map(d => new Date(d!).getTime());
    
    if (dates.length === 0) return null;
    
    const minDate = new Date(Math.min(...dates));
    const maxDate = new Date(Math.max(...dates));
    
    // Add some padding (7 days)
    minDate.setDate(minDate.getDate() - 7);
    maxDate.setDate(maxDate.getDate() + 7);
    
    return { min: minDate, max: maxDate };
  }, [project.services]);

  const getPosition = (dateStr: string | undefined) => {
    if (!dateStr || !timelineRange) return 0;
    const date = new Date(dateStr).getTime();
    const total = timelineRange.max.getTime() - timelineRange.min.getTime();
    const current = date - timelineRange.min.getTime();
    return (current / total) * 100;
  };

  const statusColors = {
    'Adiantada': 'bg-blue-500',
    'Atrasada': 'bg-red-500',
    'No Prazo': 'bg-emerald-500',
    'Não Iniciada': 'bg-gray-400',
    'Finalizada': 'bg-indigo-500'
  };

  const statusTextColors = {
    'Adiantada': 'text-blue-700 bg-blue-100',
    'Atrasada': 'text-red-700 bg-red-100',
    'No Prazo': 'text-emerald-700 bg-emerald-100',
    'Não Iniciada': 'text-gray-500 bg-gray-100',
    'Finalizada': 'text-indigo-700 bg-indigo-100'
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-xl font-bold text-gray-800">Cronograma da Obra</h3>
      </div>

      {/* Gantt Chart */}
      {timelineRange && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm overflow-x-auto">
          <h4 className="text-sm font-bold text-gray-500 uppercase mb-6">Gráfico de Gantt</h4>
          <div className="min-w-[800px] relative pb-4">
            {/* Timeline Header */}
            <div className="flex border-b border-gray-100 mb-4 pb-2">
              <div className="w-48 flex-shrink-0 font-bold text-xs text-gray-400 uppercase">Atividade</div>
              <div className="flex-1 relative h-6">
                {/* Month markers could go here, for now just a simple line */}
                <div className="absolute inset-0 flex justify-between text-[10px] text-gray-400">
                  <span>{timelineRange.min.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })}</span>
                  <span>{timelineRange.max.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })}</span>
                </div>
                {/* Today marker */}
                <div 
                  className="absolute top-0 bottom-[-400px] w-px bg-red-400 z-10"
                  style={{ left: `${getPosition(today.toISOString())}%`, height: `calc(100% + 20px + ${servicesWithStatus.length * 44}px)` }}
                >
                  <div className="bg-red-400 text-white text-[8px] px-1 rounded absolute -top-4 -left-4">HOJE</div>
                </div>
              </div>
            </div>

            {/* Rows */}
            <div className="space-y-4">
              {servicesWithStatus.map(service => {
                const left = getPosition(service.startDate);
                const right = getPosition(service.endDate);
                const width = Math.max(right - left, 2); // Min width for visibility

                return (
                  <div key={service.id} className="flex items-center group">
                    <div className="w-48 flex-shrink-0 pr-4">
                      <p className="text-xs font-bold text-gray-700 truncate" title={service.name}>{service.name}</p>
                      <p className="text-[9px] text-gray-400">{service.progress || 0}% concluído</p>
                    </div>
                    <div className="flex-1 h-6 bg-gray-50 rounded-full relative overflow-hidden">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${width}%`, left: `${left}%` }}
                        className={cn(
                          "absolute h-full rounded-full shadow-sm flex items-center justify-center overflow-hidden",
                          statusColors[service.status]
                        )}
                      >
                        {/* Progress overlay */}
                        <div 
                          className="absolute inset-0 bg-black/20"
                          style={{ width: `${service.progress || 0}%` }}
                        />
                      </motion.div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          
          {/* Legend */}
          <div className="mt-8 flex flex-wrap gap-4 pt-4 border-t border-gray-100">
            {Object.entries(statusTextColors).map(([status, classes]) => (
              <div key={status} className="flex items-center gap-2">
                <div className={cn("w-3 h-3 rounded-full", statusColors[status as keyof typeof statusColors])} />
                <span className="text-[10px] font-bold text-gray-500 uppercase">{status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-b text-black">
            <tr>
              <th className="px-4 py-3 font-semibold">Serviço</th>
              <th className="px-4 py-3 font-semibold">Início</th>
              <th className="px-4 py-3 font-semibold">Fim</th>
              <th className="px-4 py-3 font-semibold">Progresso (%)</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Acompanhamento</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {servicesWithStatus.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500 italic">Nenhum serviço cadastrado.</td>
              </tr>
            ) : (
              servicesWithStatus.map(service => {
                const duration = service.startDate && service.endDate 
                  ? Math.ceil((new Date(service.endDate).getTime() - new Date(service.startDate).getTime()) / (1000 * 60 * 60 * 24)) 
                  : '-';

                return (
                  <tr key={service.id} className="hover:bg-gray-50 border-b border-gray-100">
                    <td className="px-4 py-3 text-black font-medium">
                      {service.name}
                      <div className="text-[10px] text-gray-400">{duration} dias de duração</div>
                    </td>
                    <td className="px-4 py-3">
                      <input 
                        type="date" 
                        className="p-1 border rounded text-[11px] text-black outline-none focus:ring-2 focus:ring-blue-500"
                        value={service.startDate || ''}
                        onChange={(e) => onUpdateService(service.id, { startDate: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input 
                        type="date" 
                        className="p-1 border rounded text-[11px] text-black outline-none focus:ring-2 focus:ring-blue-500"
                        value={service.endDate || ''}
                        onChange={(e) => onUpdateService(service.id, { endDate: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input 
                          type="number" 
                          min="0"
                          max="100"
                          className="w-16 p-1 border rounded text-sm text-black outline-none focus:ring-2 focus:ring-blue-500"
                          value={service.progress || 0}
                          onChange={(e) => onUpdateService(service.id, { progress: Number(e.target.value) })}
                        />
                        <span className="text-gray-400">%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn(
                        "px-2 py-1 rounded-full text-[10px] font-bold uppercase",
                        statusTextColors[service.status]
                      )}>
                        {service.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 w-48">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-gray-500">
                          <span>Real: {service.progress || 0}%</span>
                          <span>Esp: {service.expectedProgress}%</span>
                        </div>
                        <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden relative">
                          {/* Expected bar (subtle) */}
                          <div 
                            className="absolute inset-0 bg-gray-300 opacity-30 transition-all duration-500"
                            style={{ width: `${service.expectedProgress}%` }}
                          />
                          {/* Real bar */}
                          <div 
                            className={cn(
                              "absolute h-full transition-all duration-500",
                              statusColors[service.status]
                            )}
                            style={{ width: `${service.progress || 0}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatCard({ label, value, type, color, onClick }: { label: string, value: number, type: 'currency' | 'percent', color: string, onClick?: () => void }) {
  const colorClasses = {
    blue: 'text-blue-700 bg-blue-50',
    green: 'text-green-700 bg-green-50',
    amber: 'text-amber-700 bg-amber-50',
    indigo: 'text-indigo-700 bg-indigo-50',
    rose: 'text-rose-700 bg-rose-50',
    emerald: 'text-emerald-700 bg-emerald-50'
  };
  return (
    <div 
      onClick={onClick}
      className={cn(
        "bg-white p-3 rounded-xl border border-gray-200 shadow-sm transition-all",
        onClick && "cursor-pointer hover:border-blue-300 hover:shadow-md active:scale-95"
      )}
    >
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter mb-1">{label}</p>
      <p className={cn("text-sm font-black truncate", (colorClasses as any)[color])}>
        {type === 'currency' 
          ? value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
          : `${value.toFixed(1)}%`
        }
      </p>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 px-4 py-2 text-xs font-bold transition-all border-b-2",
        active 
          ? "border-blue-700 text-blue-700 bg-blue-50/50" 
          : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function TabCompartilharProjeto({ project, onUpdateProject }: { project: Project, onUpdateProject: (p: Project) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');

  const handleAdd = () => {
    if (!email) return;
    const cleanEmail = email.trim().toLowerCase();
    const sharedWith = { ...(project.sharedWith || {}), [cleanEmail]: { role, allowedTabs: AVAILABLE_TABS.map(t => t.id) } };
    const sharedEmails = Object.keys(sharedWith);
    onUpdateProject({ ...project, sharedWith, sharedEmails });
    setEmail('');
  };

  const handleRemove = (email: string) => {
    const sharedWith = { ...(project.sharedWith || {}) };
    delete sharedWith[email];
    const sharedEmails = Object.keys(sharedWith);
    onUpdateProject({ ...project, sharedWith, sharedEmails });
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-6">
      <h3 className="text-lg font-bold">Compartilhar Obra</h3>
      <div className="space-y-4">
        <div className="flex gap-2">
          <input 
            type="email" 
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="flex-1 p-2 border rounded-lg"
            placeholder="E-mail do usuário"
          />
          <select value={role} onChange={e => setRole(e.target.value as 'viewer' | 'editor')} className="p-2 border rounded-lg">
            <option value="viewer">Visualizador</option>
            <option value="editor">Editor</option>
          </select>
          <button onClick={handleAdd} className="px-4 py-2 bg-blue-700 text-white rounded-lg">Adicionar</button>
        </div>
      </div>
      <div className="space-y-2">
        {Object.entries(project.sharedWith || {}).map(([email, share]: [string, any]) => (
          <div key={email} className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span>{email} ({(share.role || share) === 'viewer' ? 'Visualizador' : 'Editor'})</span>
            <button onClick={() => handleRemove(email)} className="text-red-600 hover:text-red-800">Remover</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function TabCompartilhar({ location, onUpdateLocation }: { location: Location, onUpdateLocation: (l: Location) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');

  const handleAdd = () => {
    if (!email) return;
    const cleanEmail = email.trim().toLowerCase();
    const sharedWith = { ...(location.sharedWith || {}), [cleanEmail]: { role, allowedTabs: AVAILABLE_TABS.map(t => t.id) } };
    const sharedEmails = Object.keys(sharedWith);
    onUpdateLocation({ ...location, sharedWith, sharedEmails });
    setEmail('');
  };

  const handleRemove = (email: string) => {
    const sharedWith = { ...(location.sharedWith || {}) };
    delete sharedWith[email];
    const sharedEmails = Object.keys(sharedWith);
    onUpdateLocation({ ...location, sharedWith, sharedEmails });
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-6">
      <h3 className="text-lg font-bold">Compartilhar Local de Obra</h3>
      <div className="space-y-4">
        <div className="flex gap-2">
          <input 
            type="email" 
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="flex-1 p-2 border rounded-lg"
            placeholder="E-mail do usuário"
          />
          <select value={role} onChange={e => setRole(e.target.value as 'viewer' | 'editor')} className="p-2 border rounded-lg">
            <option value="viewer">Visualizador</option>
            <option value="editor">Editor</option>
          </select>
          <button onClick={handleAdd} className="px-4 py-2 bg-blue-700 text-white rounded-lg">Adicionar</button>
        </div>
      </div>
      <div className="space-y-2">
        {Object.entries(location.sharedWith || {}).map(([email, share]) => (
          <div key={email} className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span>{email} ({share.role === 'viewer' ? 'Visualizador' : 'Editor'})</span>
            <button onClick={() => handleRemove(email)} className="text-red-600 hover:text-red-800">Remover</button>
          </div>
        ))}
      </div>
    </div>
  );
}
