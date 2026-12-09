import Svg, { Circle, Path, Rect } from 'react-native-svg';

const outline = { stroke: '#2C4364', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' };
const fill = {
  blue: '#8EC0FA',
  ice: '#EBF4FF',
  cyan: '#7CCBF7',
  mint: '#7DD8C8',
  indigo: '#9DB2FA',
  accentBlue: '#5B8DEF',
  coral: '#F59E7B',
  blood: '#E06D82',
};

function Planner() {
  return <>
    <Circle cx="20" cy="21" r="10.5" fill={fill.ice} {...outline} />
    <Circle cx="20" cy="21" r="7.4" fill="white" {...outline} />
    <Path d="M5.5 9.5v5c0 1.4 1 2.2 1.8 2.2s1.8-.8 1.8-2.2v-5M7.3 9.5v17.5M34.2 9.5c-2.1 2-2.1 6.2 0 8.2V27M34.2 9.5V27" fill="none" {...outline} />
    <Path d="M15.4 20.4c1.2-3.2 4.6-4.4 7.6-2.8-1.4 2.8-4.4 4-7.6 2.8Z" fill={fill.mint} {...outline} />
    <Circle cx="22.4" cy="22.8" r="2.3" fill={fill.cyan} {...outline} />
    <Circle cx="17.8" cy="23.8" r="1.7" fill={fill.blue} {...outline} />
  </>;
}

function Diary() {
  return <>
    <Rect x="8.5" y="6.5" width="21" height="27" rx="3" fill={fill.ice} {...outline} />
    <Path d="M13.5 13h11M13.5 18h10M13.5 23h6.5M13.5 28h5.5" fill="none" {...outline} />
    <Path d="M23 27.5l7.2-10.2 3.2 2.3-7.2 10.2-4.2 1.6Z" fill={fill.indigo} {...outline} />
    <Path d="M23 27.5l3.2 2.3M11.2 10.5v2M11.2 16v2M11.2 21.5v2M11.2 27v2" fill="none" {...outline} />
    <Path d="m14.5 25.5 2 2 4-4" fill="none" stroke={fill.mint} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>;
}

function Grocery() {
  return <>
    <Path d="M14.5 16c-.5-4 2.2-6.8 6.2-7.5.6 3.5-.8 6.2-4.2 7.5Z" fill={fill.mint} {...outline} />
    <Rect x="22" y="9.5" width="5.5" height="6.5" rx="1.2" fill={fill.cyan} {...outline} />
    <Circle cx="20" cy="14.2" r="2.2" fill={fill.indigo} {...outline} />
    <Path d="M5.5 11.5h4.2l1.3 4.5h21.5l-2.6 10.5H13.2L11 16" fill={fill.ice} {...outline} />
    <Path d="M15 21.2h14.5M18 16v10.5M24.5 16v10.5" fill="none" stroke="#2C4364" strokeWidth="1.15" strokeLinecap="round" />
    <Path d="M13.2 26.5l-.7 2.5h17.5" fill="none" {...outline} />
    <Circle cx="15.5" cy="31.5" r="2.2" fill={fill.blue} {...outline} />
    <Circle cx="27.5" cy="31.5" r="2.2" fill={fill.blue} {...outline} />
  </>;
}

function MedicalRecord() {
  return <>
    <Rect x="8" y="7" width="23" height="27.5" rx="3" fill={fill.ice} {...outline} />
    <Path d="M14.5 7V5.2h10V10h-10z" fill={fill.blue} {...outline} />
    <Path d="M18 13h3v2.5h2.5v3H21V21h-3v-2.5h-2.5v-3H18V13Z" fill={fill.blue} {...outline} />
    <Path d="M12.5 24h10.5M12.5 28.5h7.5" fill="none" {...outline} />
    <Path d="M27.5 27.5c-2.5-2.5-6 .8-3.5 3.4l3.5 3.4 3.5-3.4c2.5-2.6-1-5.9-3.5-3.4Z" fill={fill.accentBlue} {...outline} />
    <Path d="M24.8 30.4h1.6l.8-1.7.9 3.2.8-1.5h1.6" fill="none" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
  </>;
}

function Database() {
  return <>
    <Path d="M8 10.5h9v18.5a4.5 4.5 0 0 1-9 0V10.5Z" fill={fill.ice} {...outline} />
    <Path d="M8 20.5c2.5-1.1 5 1.1 9 0v8.5a4.5 4.5 0 0 1-9 0v-8.5Z" fill={fill.blood} {...outline} />
    <Rect x="6.5" y="6.5" width="12" height="4.2" rx="1.5" fill={fill.blue} {...outline} />
    <Path d="M13.5 14h3.5M14.5 17h2.5" fill="none" stroke="#2C4364" strokeWidth="1.3" strokeLinecap="round" />
    <Path d="M27.2 13.5C27.2 13.5 33.5 21.3 33.5 26.5a6.3 6.3 0 0 1-12.6 0c0-5.2 6.3-13 6.3-13Z" fill={fill.blood} {...outline} />
    <Path d="M27.2 24.3v4.6M24.9 26.6h4.6" fill="none" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
  </>;
}

function Guide() {
  return <>
    <Path d="M9 20v-2a11 11 0 0 1 22 0v2" fill="none" stroke="#2C4364" strokeWidth="1.8" strokeLinecap="round" />
    <Rect x="6" y="18" width="5" height="9.5" rx="2.5" fill={fill.blue} {...outline} />
    <Rect x="29" y="18" width="5" height="9.5" rx="2.5" fill={fill.blue} {...outline} />
    <Path d="M31.5 27.5V29a4 4 0 0 1-4 4H23" fill="none" {...outline} />
    <Rect x="19" y="31.5" width="4.5" height="3" rx="1.5" fill={fill.blue} {...outline} />
    <Path d="M20.5 12a7.2 7.2 0 1 1-4.5 12.8l-3.2 1 1-3.1A7.2 7.2 0 0 1 20.5 12Z" fill={fill.coral} {...outline} />
    <Path d="M18.6 17.2a2.1 2.1 0 1 1 3 1.9c-.7.4-1.1.8-1.1 1.6" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <Circle cx="20.5" cy="23" r="0.95" fill="#FFFFFF" />
  </>;
}

function Chat() {
  return <>
    <Path d="M7.5 10.5A3.5 3.5 0 0 1 11 7h15a3.5 3.5 0 0 1 3.5 3.5v9.5A3.5 3.5 0 0 1 26 23.5h-9L11.5 28v-4.5H11A3.5 3.5 0 0 1 7.5 20v-9.5Z" fill={fill.ice} {...outline} />
    <Path d="M22.5 19a2.5 2.5 0 0 1 2.5-2.5h5.5A2.5 2.5 0 0 1 33 19v6a2.5 2.5 0 0 1-2.5 2.5h-.5v3.3L26.2 27.5H25A2.5 2.5 0 0 1 22.5 25v-6Z" fill={fill.cyan} {...outline} />
    <Circle cx="14.5" cy="15.2" r="1.25" fill={fill.accentBlue} />
    <Circle cx="18.5" cy="15.2" r="1.25" fill={fill.accentBlue} />
    <Circle cx="22.5" cy="15.2" r="1.25" fill={fill.accentBlue} />
  </>;
}

function BreakfastMeal() {
  return <>
    <Path d="M16 6v3M8.5 9l2.1 2.1M23.5 9l-2.1 2.1M5.5 16.5h3M23.5 16.5h3" fill="none" stroke="#2C4364" strokeWidth="1.5" strokeLinecap="round" />
    <Path d="M10.5 20.5a5.5 5.5 0 0 1 11 0Z" fill={fill.cyan} {...outline} />
    <Path d="M6 22h20" fill="none" {...outline} />
    <Path d="M9.5 26h13" fill="none" stroke={fill.blue} strokeWidth="2" strokeLinecap="round" />
  </>;
}

function LunchMeal() {
  return <>
    <Path d="M11 15.5a5 5 0 0 1 10 0Z" fill={fill.ice} {...outline} />
    <Path d="M19.5 8.2l6.2-2.2M20.5 10.6l6.2-1.2" fill="none" {...outline} />
    <Path d="M6.5 15.5h19a9.5 9.5 0 0 1-19 0Z" fill={fill.mint} {...outline} />
    <Path d="M10.5 18.8c2.2 1.8 8.8 1.8 11 0" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
    <Path d="M12 25h8" fill="none" {...outline} />
  </>;
}

function SnackMeal() {
  return <>
    <Path d="M16 10.8c0-2.8 1.5-4.3 3.5-4.8" fill="none" {...outline} />
    <Path d="M16.5 9.3c2.2-2.5 5.5-2.5 6.8-.2-1.8 2.3-4.5 2.7-6.8.2Z" fill={fill.blue} {...outline} />
    <Path d="M16 11.3c-4.5-1.5-8 2.2-8 6.7 0 4.4 3.2 8 6 8 1.1 0 1.6-.4 2-.4s.9.4 2 .4c2.8 0 6-3.6 6-8 0-4.5-3.5-8.2-8-6.7Z" fill={fill.mint} {...outline} />
    <Path d="M11.5 16.3c0-1.5.8-2.6 2-3.1" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
  </>;
}

function DinnerMeal() {
  return <>
    <Path d="M19.5 20.5A8 8 0 0 1 9.5 10.5a8 8 0 1 0 10 10Z" fill={fill.indigo} {...outline} />
    <Circle cx="20.5" cy="10.5" r="1.4" fill={fill.cyan} stroke="#2C4364" strokeWidth="1.1" />
    <Path d="M23.5 15h3M25 13.5v3" fill="none" stroke="#2C4364" strokeWidth="1.3" strokeLinecap="round" />
  </>;
}

const illustrations = {
  planner: Planner,
  diary: Diary,
  grocery: Grocery,
  'medical-record': MedicalRecord,
  database: Database,
  chat: Chat,
  'settings-help': Guide,
};

const mealIllustrations = {
  BREAKFAST: BreakfastMeal,
  LUNCH: LunchMeal,
  SNACK: SnackMeal,
  DINNER: DinnerMeal,
};

export function HomeMealIcon({ mealType, size = 26 }) {
  const Illustration = mealIllustrations[mealType];
  if (!Illustration) return null;
  return <Svg
    testID={`home-meal-svg-${String(mealType).toLowerCase()}`}
    width={size}
    height={size}
    viewBox="0 0 32 32"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    <Illustration />
  </Svg>;
}

export default function HomeFeatureIcon({ target, size = 42 }) {
  const Illustration = illustrations[target];
  if (!Illustration) return null;
  return <Svg
    testID={`home-feature-icon-${target}`}
    width={size}
    height={size}
    viewBox="0 0 40 40"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    <Illustration />
  </Svg>;
}
