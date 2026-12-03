/**
 * Statyczna treść doradcza (z designu Claude Design — Oferta K2Biznes.html).
 *
 * To są treści które obecnie są HARDCODED w designie. W przyszłości można
 * przenieść do `offer.content` jsonb żeby per-oferta konfigurować, ale na
 * MVP zostają stałe dla całej firmy K2Biznes.
 */
import { usesDefaultSfBasis } from '@/lib/pricing/loan';
import type { ScopeVariant } from '@/lib/offers/scopeVariant';

// Uwaga 2026-07: domyślne punkty były zaszłością z oferty pisanej pod
// konkretnego klienta ("Kredyt Ekologiczny", "Audytor Energetyczny") i
// wyciekały do ofert z pustą listą potrzeb. Teraz uniwersalne; konsultant
// nadpisuje je per-oferta w formularzu (pole "Potrzeby klienta").
export const NEEDS = [
  {
    k: 'Dobór optymalnego programu wsparcia',
    v: 'Wskazujemy działanie najlepiej dopasowane do charakteru inwestycji, kryteriów naboru oraz strategicznych celów firmy.',
  },
  {
    k: 'Weryfikacja zakresu inwestycji',
    v: 'Zakres inwestycyjny zostanie zweryfikowany i doprecyzowany na etapie realizacji usługi doradczej, tak aby zmaksymalizować szanse projektu.',
  },
  {
    k: 'Kompleksowa dokumentacja',
    v: 'Wsparcie na etapie opracowywania dokumentacji aplikacyjnej i obsługa procesu składania oraz oceny wniosku.',
  },
  {
    k: 'Komunikacja z instytucją',
    v: 'Kontakt z instytucją dokonującą oceny projektu oraz wsparcie na etapie przygotowywania załączników do umowy o dofinansowanie.',
  },
];

export const SCOPE_PREP = [
  {
    t: 'Analiza potrzeb i potencjału pomysłu',
    d: 'Sprawdzamy, czy Państwa pomysł ma potencjał biznesowy i innowacyjny, i mówimy wprost, jakie ma szanse w naborze. Oceniamy kondycję finansową firmy i podpowiadamy, jak ją przygotować do procesu aplikacyjnego.',
  },
  {
    t: 'Dobór struktury i budżetu projektu',
    d: 'Zestawiamy pomysł z kryteriami formalnymi i merytorycznymi naboru. Dobieramy strukturę, zakres i wydatki tak, by projekt zyskał jak najwięcej punktów, a dotacja była możliwie wysoka.',
  },
  {
    t: 'Opracowanie dokumentacji aplikacyjnej',
    d: 'Koordynujemy i przygotowujemy całość dokumentacji: wniosek, załączniki, harmonogramy i oświadczenia. Dbamy, by komplet był spójny, zgodny z wytycznymi naboru i gotowy do złożenia.',
  },
  {
    t: 'Monitoring oceny wniosku',
    d: 'Śledzimy przebieg oceny i wprowadzamy niezbędne korekty. Gdy procedura przewiduje panel z ekspertami, przygotowujemy Państwa do rozmowy z oceniającymi.',
  },
  {
    t: 'Udział w panelu ekspertów',
    d: 'Nasi doradcy uczestniczą w panelu razem z Państwem i odpowiadają na pytania o formalne i administracyjne aspekty projektu.',
  },
  {
    t: 'Przygotowanie do podpisania umowy',
    d: 'Po pozytywnej ocenie przygotowujemy załączniki potrzebne do zawarcia umowy o dofinansowanie, żeby formalności zajęły jak najmniej czasu.',
  },
  {
    t: 'Wsparcie po negatywnej ocenie',
    d: 'Jeśli wniosek zostanie odrzucony, analizujemy ocenę i sprawdzamy, czy są realne podstawy do odwołania. Gdy są, przygotowujemy protest zgodnie z procedurą odwoławczą.',
  },
];

// Program „Kultura" (Fundusze Norweskie i EOG) rządzi się inną procedurą niż nabory
// krajowe: nie ma panelu ekspertów ani protestu, jest za to koordynacja pozwoleń
// konserwatorskich, obowiązkowe partnerstwo i komplet 46 załączników. Dlatego osobny
// zakres zamiast SCOPE_PREP, który opisuje ścieżkę dotacji na innowacje.
export const CULTURE_SCOPE_PREP = [
  {
    t: 'Weryfikacja kwalifikowalności i ocena szans',
    d: 'Sprawdzamy kryteria eliminacyjne, limit liczby mieszkańców i zgodność z wykazem KSRR 2030. Weryfikujemy arytmetykę struktury budżetu i przeprowadzamy symulację punktową wariantu obecnego oraz docelowego.',
  },
  {
    t: 'Projektowanie koncepcji i budżetu',
    d: 'Opracowujemy warianty brakujących elementów koncepcji: oferty kulturalno-edukacyjnej, dziedzictwa niematerialnego, dostępności i partnerstw. Budujemy harmonogram wsteczny z twardymi datami odcięcia.',
  },
  {
    t: 'Koordynacja dokumentów urzędowych',
    d: 'Prowadzimy harmonogram postępowań: wniosku o pozwolenie konserwatorskie na prowadzenie prac, pozwolenia na budowę oraz opinii konserwatora o stanie zachowania zabytku. Pilnujemy dat odcięcia i koordynujemy prace projektantów, konserwatorów i pozostałych wykonawców. Za przygotowanie i kompletność dokumentacji technicznej oraz konserwatorskiej odpowiada Klient wraz ze swoimi wykonawcami.',
  },
  {
    t: 'Partnerstwa krajowe i zagraniczne',
    d: 'Negocjujemy i redagujemy umowę partnerską z partnerem polskim, wspieramy w pozyskaniu partnera z Państwa-Darczyńcy i przygotowujemy list intencyjny.',
  },
  {
    t: 'Analizy finansowe i pomoc publiczna',
    d: 'Przeprowadzamy test pomocy publicznej w wariancie inwestycyjnym i operacyjnym, kalkulujemy maksymalną kwotę pomocy oraz budujemy model przychodów i kosztów eksploatacji do końca okresu trwałości.',
  },
  {
    t: 'Redakcja wniosku i załączników',
    d: 'Opracowujemy tabelę kosztów, preliminarz kwartalny i komplet 46 załączników. Prowadzimy kontrolę krzyżową spójności oraz wspieramy przy podpisach kwalifikowanych i wysyłce przez e-Doręczenia.',
  },
  {
    t: 'Obsługa oceny wniosku',
    d: 'Reagujemy na wezwanie do uzupełnienia w ciągu doby, przygotowujemy odwołanie od oceny formalnej i prowadzimy Klienta do podpisania umowy o dofinansowanie.',
  },
];

// Obsługa i rozliczanie projektu EOG. Warunki cenowe trzymamy tutaj, a nie w sekcji 04
// (model wynagrodzenia) — na granatowym tle akordeonu były nieczytelne. Instytucją jest
// Operator Programu (MKiDN), nie IP/IZ jak w naborach krajowych.
export const CULTURE_SCOPE_EXEC = [
  {
    t: 'Spotkanie wprowadzające do realizacji projektu',
    d: 'Zasady informacji i promocji środków Mechanizmu Finansowego EOG, analiza zapisów umowy w sprawie projektu, omówienie harmonogramu zadań.',
  },
  {
    t: 'Monitoring harmonogramu rzeczowo-finansowego',
    d: 'Bieżący nadzór nad postępem realizacji i zgodnością z umową w sprawie projektu. Przygotowywanie dokumentów dotyczących zmian w harmonogramie.',
  },
  {
    t: 'Nadzór nad wyborem wykonawców i dostawców',
    d: 'Przygotowanie dokumentacji zamówień w ramach projektu, zgodnie z zasadą konkurencyjności.',
  },
  {
    t: 'Wnioski o płatność',
    d: 'Przygotowywanie wniosków o płatność zaliczkową, okresową i końcową w oparciu o dokumenty przekazane przez Klienta.',
  },
  {
    t: 'Wsparcie przy kontrolach w okresie realizacji',
    d: 'Audyt dokumentacji projektu oraz czynny udział Managera Projektu podczas kontroli prowadzonych w okresie realizacji. Zawarte w wynagrodzeniu miesięcznym.',
  },
  {
    t: 'Kontakt z Operatorem Programu',
    d: 'Bieżąca komunikacja z Ministerstwem Kultury i Dziedzictwa Narodowego oraz obsługa skrzynki e-Doręczeń w sprawach projektu.',
  },
  {
    t: 'Wynagrodzenie za obsługę i rozliczanie',
    d: '3 000 zł netto miesięcznie przez okres realizacji projektu. Kwota obejmuje wsparcie przy kontrolach w tym okresie. Raport końcowy, monitoring okresu trwałości oraz kontrole po zakończeniu realizacji rozliczamy według stawki godzinowej albo indywidualnej wyceny.',
  },
  {
    t: 'Finansowanie obsługi z budżetu projektu',
    d: 'Ogłoszenie o naborze przewiduje koszty pośrednie w formie ryczałtu równego 3% sumy kosztów bezpośrednich kwalifikowalnych. Kategoria ta obejmuje między innymi usługi niezbędne do funkcjonowania projektu, więc wynagrodzenie za obsługę zwykle finansuje się właśnie z niej. Kwalifikowalność konkretnego wydatku potwierdza Operator Programu.',
  },
];

export const SCOPE_EXEC = [
  {
    t: 'Spotkanie wprowadzające do realizacji projektu',
    d: 'Omawiamy zasady informacji i promocji, zapisy umowy o dofinansowanie oraz harmonogram zadań zaplanowanych w projekcie.',
  },
  {
    t: 'Monitoring harmonogramu rzeczowo-finansowego',
    d: 'Na bieżąco nadzorujemy postęp projektu i jego zgodność z założeniami umowy.',
  },
  {
    t: 'Dokumenty dot. zmian w harmonogramie',
    d: 'Przygotowujemy wnioski i aneksy związane ze zmianami harmonogramu rzeczowo-finansowego.',
  },
  {
    t: 'Nadzór nad wyborem wykonawców i dostawców',
    d: 'Przygotowujemy dokumentację zamówień w projekcie, zgodnie z zasadą konkurencyjności.',
  },
  {
    t: 'Wnioski o płatność',
    d: 'Przygotowujemy wnioski o płatność zaliczkową, refundacyjną, sprawozdawczą i końcową.',
  },
  {
    t: 'Konsultacje i doradztwo bieżące',
    d: 'Wspieramy Państwa na co dzień w prawidłowej realizacji projektu zgodnie z umową o dofinansowanie.',
  },
  {
    t: 'Audyt dokumentacji i obsługa kontroli',
    d: 'Audytujemy dokumentację na wypadek kontroli, a Manager Projektu uczestniczy w kontroli na miejscu.',
  },
  {
    t: 'Kontakt z instytucją i obsługa systemu',
    d: 'Na bieżąco kontaktujemy się z instytucją przyznającą dofinansowanie i obsługujemy system teleinformatyczny.',
  },
];

// =============================================================================
// Rejestr wariantów zakresu — jedno miejsce, w którym wariant łączy się z
// treścią. Oferta pyta o zestaw TYLKO tutaj, więc nowy wariant nie wymaga
// szukania warunków rozsianych po `page.tsx`.
//
// `hasExecFee`: czy w cenniku pokazujemy kafelek wynagrodzenia za obsługę.
// W Kulturze warunki obsługi stoją w sekcji 03 (na granatowym tle akordeonu
// cennika były nieczytelne), więc kafelek byłby powtórzeniem.
// =============================================================================

export const SCOPE_BY_VARIANT: Record<
  ScopeVariant,
  { prep: typeof SCOPE_PREP; exec: typeof SCOPE_EXEC; hasExecFee: boolean }
> = {
  standard: { prep: SCOPE_PREP, exec: SCOPE_EXEC, hasExecFee: true },
  culture: { prep: CULTURE_SCOPE_PREP, exec: CULTURE_SCOPE_EXEC, hasExecFee: false },
};


export const PROCESS = [
  {
    t: 'Spotkanie z klientem',
    d: 'Omawiamy możliwości aplikowania, zakres współpracy i realne szanse Państwa projektu.',
  },
  {
    t: 'Wysłanie oferty',
    d: 'W ciągu 2 dni roboczych od spotkania otrzymują Państwo ofertę dopasowaną do Państwa projektu.',
  },
  {
    t: 'Omówienie oferty',
    d: 'Po 5 dniach roboczych sami się z Państwem kontaktujemy, by omówić ofertę i odpowiedzieć na pytania.',
  },
  {
    t: 'Akceptacja oferty',
    d: 'Potwierdzają Państwo zakres współpracy i gotowość do podpisania umowy.',
  },
  {
    t: 'Podpisana umowa. Start prac',
    d: 'Po podpisaniu umowy przez obie strony przystępujemy do przygotowania dokumentacji aplikacyjnej Państwa projektu.',
  },
];

export const AFTER_PHASES = [
  { month: 'M1', t: 'Start współpracy', d: 'Kick-off, wymiana danych, powołanie zespołu projektowego.' },
  { month: 'M1–M2', t: 'Analiza i dobór zakresu', d: 'Finalizacja założeń, analiza kryteriów, konsultacje z audytorem energetycznym.' },
  { month: 'M2–M3', t: 'Opracowanie dokumentacji', d: 'Wniosek aplikacyjny, załączniki, harmonogramy, oświadczenia.' },
  { month: 'M3', t: 'Złożenie wniosku', d: 'Rejestracja w systemie instytucji oceniającej, kontrola formalna.' },
  { month: 'M3–M6', t: 'Ocena wniosku', d: 'Monitoring oceny, udział w panelu ekspertów (jeśli wymagany).' },
  { month: 'M6–M7', t: 'Umowa o dofinansowanie', d: 'Przygotowanie załączników, podpisanie umowy z BGK/instytucją.' },
  { month: 'M7–M30', t: 'Realizacja projektu', d: 'Opcjonalna obsługa rozliczeniowa: wnioski o płatność, kontrole, sprawozdania.' },
];

export const CLIENT_LOGOS = [
  'ZUGIL', 'AKPOL', 'STALMEX', 'POLCOPPER', 'EKOTECH',
  'INNOVA', 'TERMOPLAST', 'MAŁOPOLSKA S.A.', 'AGRO-MAX', 'EUROPLAST', 'HYDRO-TECH', 'STAL-MONT',
];

export const FAQ_ITEMS = [
  {
    q: 'Co, jeśli nasz wniosek nie otrzyma dofinansowania?',
    a: 'Wynagrodzenie wynikowe (success fee) płacą Państwo dopiero po pozytywnej ocenie wniosku. Jeśli wniosek zostanie odrzucony, a szanse będą realne, przygotujemy protest zgodnie z procedurą odwoławczą.',
  },
  {
    q: 'Czy mogę sam złożyć wniosek, a Wy tylko go zweryfikujecie?',
    a: 'Tak. Możemy pracować w modelu pełnego prowadzenia projektu lub jako konsultant wspierający — w zależności od Państwa zasobów i potrzeb. W tym drugim przypadku wycena jest indywidualna.',
  },
  {
    q: 'Jak długo trwa przygotowanie dokumentacji?',
    a: 'Standardowo 6–10 tygodni od startu współpracy do złożenia wniosku — zależy od złożoności projektu oraz harmonogramu naboru.',
  },
  {
    q: 'Czy współpraca obejmuje obsługę po przyznaniu dofinansowania?',
    a: 'Tak. Po decyzji o dofinansowaniu możemy poprowadzić projekt także w fazie realizacji i rozliczania. Czy obsługa jest opcjonalna, czy wliczona w cenę, wskazuje sekcja „Model wynagrodzenia” tej oferty.',
  },
  {
    q: 'Kto jest właścicielem dokumentacji po zakończeniu współpracy?',
    a: 'Państwo. Całą dokumentację aplikacyjną i materiały powstałe w ramach usługi przekazujemy w formie edytowalnej, a po opłaceniu wszystkich faktur wynikających z umowy stają się one Państwa własnością.',
  },
  {
    q: 'Jak wygląda ochrona danych i informacji poufnych?',
    a: 'Na życzenie klienta lub gdy wymaga tego specyfika projektu, współpracę rozpoczynamy od podpisania NDA. Dane przechowujemy w zaszyfrowanej formie na serwerach zlokalizowanych w UE.',
  },
];

// =============================================================================
// Oferta pożyczkowa (offer_kind='loan') — teksty domyślne.
//
// Pożyczka to finansowanie ZWROTNE: inny język niż dotacja (decyzja pożyczkowa
// zamiast oceny wniosku, karencja i oprocentowanie zamiast intensywności,
// brak protestu i brak etapu rozliczania w modelu miesięcznym).
// =============================================================================

export const LOAN_SCOPE_PREP = [
  {
    t: 'Analiza potrzeb i zdolności pożyczkowej',
    d: 'Oceniamy kondycję finansową firmy i dobieramy produkt oraz kwotę do Państwa realnej zdolności pożyczkowej, tak aby wniosek miał mocne podstawy do pozytywnej decyzji. Zaczynamy od liczb, bo od nich zależy, na jaką kwotę i na jakich warunkach można realnie liczyć.',
  },
  {
    t: 'Dobór instrumentu i struktury finansowania',
    d: 'Zestawiamy planowaną inwestycję z warunkami produktu: zakresem wydatków kwalifikowanych, okresem spłaty i karencją. Na tej podstawie proponujemy strukturę finansowania dopasowaną do Państwa planów i możliwości spłaty.',
  },
  {
    t: 'Opracowanie kompletnej dokumentacji',
    d: 'Przygotowujemy wniosek o udzielenie pożyczki wraz z załącznikami: biznesplanem, prognozami finansowymi i harmonogramem inwestycji. Dbamy, by dokumenty były spójne i kompletne, co zmniejsza ryzyko wezwań do uzupełnień.',
  },
  {
    t: 'Prowadzenie sprawy do decyzji',
    d: 'Odpowiadamy na pytania instytucji finansującej, uzupełniamy dokumenty i prowadzimy sprawę aż do decyzji pożyczkowej. Na każdym etapie wiedzą Państwo, na jakim jesteśmy punkcie.',
  },
  {
    t: 'Przygotowanie do umowy',
    d: 'Po pozytywnej decyzji pomagamy skompletować dokumenty potrzebne do podpisania umowy pożyczki i uruchomienia środków, aby inwestycja mogła ruszyć bez zbędnej zwłoki.',
  },
];

export const LOAN_PROCESS = [
  {
    t: 'Spotkanie z klientem',
    d: 'Rozmawiamy o planowanej inwestycji, Państwa potrzebach finansowych i zakresie współpracy.',
  },
  {
    t: 'Wysłanie oferty',
    d: 'W ciągu 2 dni roboczych od spotkania otrzymują Państwo ofertę dopasowaną do Państwa potrzeb.',
  },
  {
    t: 'Akceptacja oferty',
    d: 'Potwierdzają Państwo zakres współpracy i gotowość do podpisania umowy.',
  },
  {
    t: 'Wniosek o pożyczkę',
    d: 'Kompletujemy dokumentację i składamy wniosek do instytucji finansującej.',
  },
  {
    t: 'Decyzja i wypłata środków',
    d: 'Po pozytywnej decyzji pożyczkowej podpisywana jest umowa, a środki trafiają do Państwa firmy.',
  },
];

const SF_FEE_FAQ_DEFAULT = {
  q: 'Kiedy płacę wynagrodzenie wynikowe?',
  a: 'Dopiero po pozytywnej decyzji pożyczkowej, od kwoty faktycznie przyznanej pożyczki. Jeśli pożyczka nie zostanie przyznana, wynagrodzenie wynikowe nie jest należne, a opłata wstępna pokrywa koszt przygotowania dokumentacji.',
};

const SF_FEE_FAQ_CUSTOM_BASIS = {
  q: 'Kiedy płacę wynagrodzenie wynikowe?',
  a: 'Podstawę naliczenia i termin płatności wskazują sekcja „Model wynagrodzenia” tej oferty oraz umowa o współpracy. Jeśli pożyczka nie zostanie przyznana, wynagrodzenie wynikowe nie jest należne, a opłata wstępna pokrywa koszt przygotowania dokumentacji.',
};

/**
 * Lead sekcji 04 („Model wynagrodzenia") dla oferty pożyczkowej.
 *
 * Wariant domyślny nazywa podstawę naliczenia; wariant `CUSTOM_BASIS` jej NIE
 * nazywa, bo oferta z własnym `content.loan.sfNote` opisuje ją przy kwocie
 * (albo świadomie nie opisuje wcale). Dopowiadanie tu „liczonym od kwoty
 * przyznanej pożyczki" byłoby sprzeczne z tym, co klient czyta kilka akapitów
 * niżej — a właśnie tę sprzeczność tu zdejmujemy.
 */
export const LOAN_PRICING_LEAD =
  'Współpracę proponujemy w modelu opartym na opłacie wstępnej oraz wynagrodzeniu ' +
  'wynikowym, liczonym od kwoty przyznanej pożyczki. Nasz sukces zależy od sukcesu ' +
  'Państwa wniosku.';

export const LOAN_PRICING_LEAD_CUSTOM_BASIS =
  'Współpracę proponujemy w modelu opartym na opłacie wstępnej oraz wynagrodzeniu ' +
  'wynikowym. Nasz sukces zależy od sukcesu Państwa wniosku.';

const LOAN_FAQ_BASE = [
  {
    q: 'Czym pożyczka różni się od dotacji?',
    a: 'Pożyczkę trzeba zwrócić, ale na warunkach preferencyjnych: z niższym oprocentowaniem niż kredyt komercyjny i zwykle z karencją w spłacie kapitału. W zamian jest szerzej dostępna i szybsza niż konkursy dotacyjne, a środki można przeznaczyć na inwestycję zaraz po podpisaniu umowy.',
  },
  SF_FEE_FAQ_DEFAULT,
  {
    q: 'Ile trwa proces do decyzji?',
    a: 'Zwykle od kilku do kilkunastu tygodni, zależnie od kompletności dokumentów po Państwa stronie oraz od instytucji finansującej. Prowadzimy sprawę do końca i na każdym etapie informujemy Państwa o postępach.',
  },
  {
    q: 'Jakie dokumenty będą potrzebne?',
    a: 'Przede wszystkim sprawozdania finansowe, dokumenty rejestrowe firmy oraz opis i kosztorys planowanej inwestycji. Pełną listę przekazujemy na starcie współpracy i pomagamy ją skompletować, żeby ograniczyć liczbę uzupełnień.',
  },
  {
    q: 'Kto jest właścicielem dokumentacji po zakończeniu współpracy?',
    a: 'Państwo. Całą dokumentację i materiały powstałe w ramach usługi przekazujemy w formie edytowalnej, a po opłaceniu wszystkich faktur wynikających z umowy stają się one Państwa własnością.',
  },
  {
    q: 'Jak wygląda ochrona danych i informacji poufnych?',
    a: 'Na życzenie klienta lub gdy wymaga tego specyfika projektu, współpracę rozpoczynamy od podpisania NDA. Dane przechowujemy w zaszyfrowanej formie na serwerach zlokalizowanych w UE.',
  },
];

/**
 * FAQ pożyczkowe dla konkretnej oferty.
 *
 * Odpowiedź „Kiedy płacę wynagrodzenie wynikowe?" twierdzi w wariancie
 * domyślnym dwie rzeczy: KIEDY (po decyzji pożyczkowej) i OD CZEGO (kwota
 * przyznanej pożyczki). Oferta z własnym `sfNote` może przeczyć obu (FRS liczy
 * od kwoty umorzenia, PAKCER płaci w transzach), więc wtedy odsyłamy do
 * cennika i umowy zamiast powtarzać nieprawdę.
 *
 * Bez zmian zostaje to, co jest prawdą w każdym wariancie: brak pożyczki =
 * brak wynagrodzenia wynikowego, a opłata wstępna pokrywa dokumentację.
 */
export function loanFaqItems(sfNote: string | undefined): Array<{ q: string; a: string }> {
  if (usesDefaultSfBasis(sfNote)) return LOAN_FAQ_BASE;
  return LOAN_FAQ_BASE.map((item) =>
    item === SF_FEE_FAQ_DEFAULT ? SF_FEE_FAQ_CUSTOM_BASIS : item,
  );
}

// =============================================================================
// Sam zakres 2 (offer_kind='exec') — realizacja i rozliczenie projektu, który
// ma już decyzję o dofinansowaniu. Zakres prac to `SCOPE_EXEC` wyżej: to ta
// sama usługa, którą w ofercie dotacyjnej sprzedajemy jako etap drugi, tu
// stojąca samodzielnie. Proces i FAQ muszą być osobne, bo dotacyjne mówią o
// aplikowaniu — czyli o etapie, który u tego klienta już się wydarzył.
// =============================================================================

export const EXEC_PROCESS = [
  {
    t: 'Spotkanie z klientem',
    d: 'Omawiamy Państwa projekt, obowiązki wynikające z umowy o dofinansowanie i oczekiwany zakres obsługi.',
  },
  {
    t: 'Wysłanie oferty',
    d: 'W ciągu 2 dni roboczych od spotkania otrzymują Państwo ofertę dopasowaną do Państwa projektu.',
  },
  {
    t: 'Akceptacja oferty',
    d: 'Potwierdzają Państwo zakres obsługi i gotowość do podpisania umowy.',
  },
  {
    t: 'Podpisana umowa. Przejęcie projektu',
    d: 'Przechodzimy przez umowę o dofinansowanie, harmonogram rzeczowo-finansowy i dotychczasową korespondencję z instytucją, żeby przejąć projekt bez luk.',
  },
  {
    t: 'Start obsługi',
    d: 'Zaczynamy od spotkania wprowadzającego, następnie przygotowujemy plan wniosków o płatność i na bieżąco nadzorujemy realizację projektu.',
  },
];

export const EXEC_FAQ_ITEMS = [
  {
    q: 'Czy można przekazać Państwu projekt, którego wniosek przygotował ktoś inny?',
    a: 'Tak. To typowy przypadek dla tej usługi. Na starcie przechodzimy przez umowę o dofinansowanie, harmonogram rzeczowo-finansowy i dotychczasową korespondencję z instytucją, żeby przejąć projekt bez luk.',
  },
  {
    q: 'Czy w tej ofercie jest wynagrodzenie od kwoty dofinansowania?',
    a: 'Nie. Dofinansowanie zostało już przyznane, więc nie ma tu wynagrodzenia wynikowego ani opłaty wstępnej. Płacą Państwo wyłącznie stałą stawkę miesięczną za prowadzenie i rozliczanie projektu.',
  },
  {
    q: 'Od czego zależy długość współpracy?',
    a: 'Od okresu realizacji wskazanego w umowie o dofinansowanie. Wynagrodzenie jest miesięczne, więc płacą Państwo tylko za faktyczny czas obsługi projektu.',
  },
  {
    q: 'Kto prowadzi kontakt z instytucją?',
    a: 'Bieżącą korespondencję i obsługę systemu teleinformatycznego prowadzimy my. Decyzje po stronie firmy zawsze zostają u Państwa, a w kontroli uczestniczymy razem z Państwem.',
  },
  {
    q: 'Kto jest właścicielem dokumentacji po zakończeniu współpracy?',
    a: 'Państwo. Całą dokumentację i materiały powstałe w ramach usługi przekazujemy w formie edytowalnej, a po opłaceniu wszystkich faktur wynikających z umowy stają się one Państwa własnością.',
  },
  {
    q: 'Jak chronimy dane i informacje poufne?',
    a: 'Na życzenie klienta lub gdy wymaga tego specyfika projektu, współpracę rozpoczynamy od podpisania NDA. Dane przechowujemy w zaszyfrowanej formie na serwerach zlokalizowanych w UE.',
  },
];

// =============================================================================
// Zdania pod tytułami bloków zakresu (sekcja 03) i leady procesu (sekcja 05).
// Jedno źródło dla strony oferty i slajdów PDF — wcześniej powielone w trzech
// miejscach. Redakcja sprzedażowa 2026-12.
// =============================================================================

/** Dotacja, zakładka 1 (także Kultura). */
export const SCOPE_PREP_INTRO =
  'Szczegółowy zakres prac na etapie przygotowania kompletnej dokumentacji aplikacyjnej dla Projektu.';

/** Dotacja, zakładka 2 „Obsługa i rozliczanie projektu” (także Kultura). */
export const SCOPE_EXEC_INTRO =
  'Po pozytywnej decyzji o dofinansowaniu możemy poprowadzić Państwa projekt także na etapie ' +
  'realizacji, od spotkania wprowadzającego po rozliczenie końcowe.';

/** Pożyczka — domyślne zdanie pod tytułem bloku (nadpisywalne per oferta). */
export const LOAN_SCOPE_INTRO =
  'Szczegółowy zakres prac: od oceny Państwa zdolności pożyczkowej, przez przygotowanie ' +
  'kompletnego wniosku, po uruchomienie środków.';

/** Realizacja i rozliczenie (offer_kind='exec'). */
export const EXEC_SCOPE_INTRO =
  'Szczegółowy zakres prac przy realizacji i rozliczeniu Państwa projektu, który ma już ' +
  'decyzję o dofinansowaniu.';

/** Lead sekcji 05 dla dotacji i pożyczki (nagłówek „Od spotkania do umowy”). */
export const PROCESS_LEAD =
  'Przejrzysty proces współpracy: od pierwszego kontaktu po podpisanie umowy.';

/**
 * Lead sekcji 05 dla realizacji (nagłówek „Od spotkania do startu obsługi”):
 * proces tej oferty kończy się przejęciem projektu, nie podpisaniem umowy.
 */
export const EXEC_PROCESS_LEAD =
  'Przejrzysty proces współpracy: od pierwszego kontaktu po przejęcie projektu i start obsługi.';
