export type WellFilter = 'bombeando' | 'agua' | 'seco' | 'todos' | 'campo'

export type FieldStatus = 'agua' | 'pouca' | 'seco' | 'nao_achei'

export type WellProps = {
  idt_ponto: number
  latitude: number
  longitude: number
  nome_municipio: string | null
  local_ponto: string | null
  nome_ponto: string | null
  natureza_ponto: string | null
  tipo_situacao: string | null
  uso_agua: string | null
  aquifero: string | null
  profundidade_m: number | null
  ph: number | null
  condutiv_eletrica_micro_s: number | null
  nivel_dinamico_m: number | null
  nivel_estatico_m: number | null
  vazao_especifica_m3_h: number | null
  data_perfuracao: string | null
  data_cadastro: string | null
}

export type WellFeature = {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: WellProps
}

export type WellCollection = {
  type: 'FeatureCollection'
  features: WellFeature[]
}

export type FieldMark = {
  id: string
  lat: number
  lng: number
  accuracy: number | null
  name: string
  status: FieldStatus
  notes: string
  siagasId: number | null
  createdAt: string
}

export type GpsFix = {
  lat: number
  lng: number
  accuracy: number
  heading: number | null
}

export type GeologyClass = 'alto' | 'cob' | 'medb' | 'baixo' | 'nd'

export type GeologyHit = {
  classe: GeologyClass
  nome: string
  litotipos: string
  lat: number
  lng: number
}
