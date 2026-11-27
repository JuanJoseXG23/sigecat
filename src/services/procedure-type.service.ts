import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { firestore } from '@/services/firebase'
import type { ProcedureType, ProcedureTypeInput } from '@/types/procedure-type'
import { STANDARD_FLOW } from '@/lib/expedient-workflow'

const COLLECTION = 'tiposTramite'

export async function listProcedureTypes(): Promise<ProcedureType[]> {
  const result = await getDocs(collection(firestore, COLLECTION))
  return result.docs
    .map((item) => item.data() as ProcedureType)
    .filter((item) => item.activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/** El tipo de trámite aunque esté desactivado: los expedientes ya registrados lo conservan. */
export async function getProcedureType(id?: string): Promise<ProcedureType | null> {
  if (!id) return null
  const result = await getDoc(doc(firestore, COLLECTION, id))
  return result.exists() ? (result.data() as ProcedureType) : null
}

export async function getActiveProcedureType(id?: string): Promise<ProcedureType | null> {
  const type = await getProcedureType(id)
  return type?.activo ? type : null
}

export async function saveProcedureType(values: ProcedureTypeInput, id?: string): Promise<void> {
  const reference = id ? doc(firestore, COLLECTION, id) : doc(collection(firestore, COLLECTION))
  const data = {
    nombre: values.nombre.trim(),
    descripcion: values.descripcion?.trim() ?? '',
    diasRespuesta: values.diasRespuesta,
    requiereVisita: values.requiereVisita,
    requiereRevisionJuridica: values.requiereRevisionJuridica,
    flujoEstados: STANDARD_FLOW,
    fechaActualizacion: serverTimestamp(),
  }
  if (id) await updateDoc(reference, data)
  else
    await setDoc(reference, {
      ...data,
      id: reference.id,
      activo: true,
      fechaCreacion: serverTimestamp(),
    })
}

export async function deactivateProcedureType(id: string): Promise<void> {
  await updateDoc(doc(firestore, COLLECTION, id), {
    activo: false,
    fechaActualizacion: serverTimestamp(),
  })
}
