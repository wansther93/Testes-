import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User
} from 'firebase/auth';
import { 
  getFirestore, 
  doc,
  getDocFromServer,
  type Firestore 
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Inicialização oficial do Cloud Firestore com databaseId do projeto conforme Firebase Skill
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Validação de conectividade com o Cloud Firestore conforme instrução do Firebase Skill
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Aviso de conectividade: Firestore operando em modo offline.");
    }
  }
}
testConnection();

export const loginWithGoogle = async (): Promise<User | null> => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    console.error('Erro ao fazer login com o Google:', error);
    throw error;
  }
};

export const signInWithGoogle = loginWithGoogle;

export const logout = async (): Promise<void> => {
  try {
    await firebaseSignOut(auth);
  } catch (error) {
    console.error('Erro ao sair da conta:', error);
    throw error;
  }
};

export { onAuthStateChanged };
export type { User };
