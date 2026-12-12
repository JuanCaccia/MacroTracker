import type {
  ActivityLevel,
  AdaptiveTdeeResult,
  CalculatedMacros,
  CalendarDate,
  DailyNutritionSummary,
  GoalType,
  Sex,
  WeightMovingAveragePoint
} from '../../domain/types'

export const DEFAULT_MEAL_SLOTS = ['Desayuno', 'Almuerzo', 'Merienda', 'Cena'] as const

export interface UserProfileDTO {
  id: string
  sex: Sex
  birthDate: CalendarDate
  heightCm: number
  activityLevel: ActivityLevel
  mealSlots: string[]
  updatedAt: string
}

export interface UpsertUserProfileInput {
  sex: Sex
  birthDate: CalendarDate
  heightCm: number
  activityLevel: ActivityLevel
  mealSlots: string[]
}

export interface NutritionGoalDTO {
  id: string
  goalType: GoalType
  weeklyRateKg: number
  targetKcal: number
  targetProteinG: number
  targetCarbsG: number
  targetFatG: number
  startDate: CalendarDate
  endDate: CalendarDate | null
}

export interface CreateNutritionGoalInput {
  goalType: GoalType
  weeklyRateKg: number
  targetKcal: number
  targetProteinG: number
  targetCarbsG: number
  targetFatG: number
  effectiveDate: CalendarDate
}

export interface WeightLogDTO {
  id: string
  loggedDate: CalendarDate
  weightKg: number
  notes: string | null
}

export interface FoodLogDTO {
  id: string
  loggedDate: CalendarDate
  mealSlot: string
  foodId: string | null
  foodNameSnapshot: string
  quantityG: number
  kcalSnapshot: number
  proteinSnapshot: number
  carbsSnapshot: number
  fatSnapshot: number
  loggedAt: string
}

export interface DiaryMealBlockDTO {
  mealSlot: string
  items: FoodLogDTO[]
  subtotal: CalculatedMacros
}

export interface DiaryDayDTO {
  date: CalendarDate
  needsOnboarding: boolean
  profile: UserProfileDTO | null
  activeGoal: NutritionGoalDTO | null
  mealSlots: string[]
  blocks: DiaryMealBlockDTO[]
  summary: DailyNutritionSummary
  weightLog: WeightLogDTO | null
}

export interface DailyAdherencePointDTO {
  date: CalendarDate
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
}

export interface WeeklyAdherenceDTO {
  fromDate: CalendarDate
  toDate: CalendarDate
  daysLogged: number
  avgKcal: number
  avgProteinG: number
  targetKcal: number | null
  targetProteinG: number | null
  kcalAdherencePct: number | null
  proteinAdherencePct: number | null
  daily: DailyAdherencePointDTO[]
}

export interface ProgressSummaryDTO {
  today: CalendarDate
  rangeDays: number
  profile: UserProfileDTO | null
  activeGoal: NutritionGoalDTO | null
  latestWeight: WeightLogDTO | null
  weightSeries: WeightMovingAveragePoint[]
  weeklyAdherence: WeeklyAdherenceDTO
  bmrKcal: number | null
  initialTdeeKcal: number | null
  adaptiveTdee: AdaptiveTdeeResult | null
  adaptiveTdeeUnavailableReason: 'MISSING_PROFILE' | 'MISSING_ACTIVE_GOAL' | 'MISSING_WEIGHT' | null
}
