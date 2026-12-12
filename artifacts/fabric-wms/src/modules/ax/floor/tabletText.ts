// Words on the tablet in four languages. The English wording is the key, so a phrase with no translation shows in English and nothing is ever blank.
// A "{}" is filled with a number or name. Sesotho is "st" in the API; the shared lib/i18n.ts has no Sesotho, so the tablet keeps its own table (columns: Afrikaans, isiZulu, Sesotho).
// NOT VERIFIED: every isiZulu and Sesotho phrase (and the Afrikaans too) is a first draft written without a speaker. BMA must have each column checked by a first-language speaker before
// the tablets are relied on. Rows marked "// check" are the ones the writer was least sure about. Reject-reason names and messages typed by the server (errors) stay in English for now.
export type TLang = "en" | "af" | "zu" | "st";
export const TLANGS: { code: TLang; native: string }[] = [{ code: "en", native: "English" }, { code: "af", native: "Afrikaans" }, { code: "zu", native: "isiZulu" }, { code: "st", native: "Sesotho" }];
/** The API also knows "xh" (isiXhosa); the tablet does not offer it, so it shows English. */
export const toTLang = (l: string | undefined | null): TLang => (l === "af" || l === "zu" || l === "st" ? l : "en");

const T: Record<string, [string, string, string]> = {
  // sign-in
  "Clock number": ["Klokkaartnommer", "Inombolo yewashi", "Nomoro ya oloki"], // check st
  "Enter your clock number": ["Tik jou klokkaartnommer", "Faka inombolo yewashi lakho", "Kenya nomoro ya hao ya oloki"], // check st
  "Your PIN": ["Jou PIN", "I-PIN yakho", "PIN ya hao"],
  "Choose a PIN of 4 numbers": ["Kies 'n PIN van 4 syfers", "Khetha i-PIN yezinombolo ezi-4", "Kgetha PIN ya dinomoro tse 4"], // check zu,st
  "Type the PIN again": ["Tik die PIN weer", "Bhala i-PIN futhi", "Ngola PIN hape"], // check st
  "The two PINs are not the same": ["Die twee PIN's is nie dieselfde nie", "Ama-PIN amabili awafani", "Di-PIN tse pedi ha di tshwane"], // check zu,st
  "Sign in": ["Teken in", "Ngena", "Kena"],
  "Sign out": ["Teken uit", "Phuma", "Tsoa"],
  "Switch operator": ["Wissel operateur", "Shintsha opharetha", "Fetola opareitara"], // check st
  "Recent": ["Onlangs", "Kamuva nje", "Haufinyane"],
  "Language": ["Taal", "Ulimi", "Puo"],
  "Back": ["Terug", "Emuva", "Morao"],
  "Next": ["Volgende", "Okulandelayo", "E latelang"],
  "Go": ["Gaan", "Hamba", "Tsamaya"],
  "Hello {}": ["Hallo {}", "Sawubona {}", "Dumela {}"],
  "That PIN is not right.": ["Daardie PIN is nie reg nie.", "Leyo PIN ayilungile.", "PIN eo ha e a nepahala."],
  "That clock number is not on the list. Ask your supervisor.": ["Daardie nommer is nie op die lys nie. Vra jou toesighouer.", "Leyo nombolo ayikhoohlwini. Buza umphathi wakho.", "Nomoro eo ha e lethathamong. Botsa molaoli oa hao."], // check zu,st
  // home
  "My machines": ["My masjiene", "Imishini yami", "Metjhini tsa ka"], // check st
  "All machines": ["Alle masjiene", "Yonke imishini", "Metjhini kaofela"], // check st
  "Add a machine": ["Voeg masjien by", "Engeza umshini", "Kenya metjhini"], // check st
  "Scan or type the machine code": ["Skandeer of tik die masjienkode", "Skena noma ubhale ikhodi yomshini", "Skena kapa o ngole khoutu ya metjhini"], // check st
  "No machines yet. Tap Add a machine.": ["Nog geen masjiene nie. Druk Voeg masjien by.", "Akukho mishini okwamanje. Thinta Engeza umshini.", "Ha ho metjhini hona joale. Tobetsa Kenya metjhini."], // check zu,st
  "All departments": ["Alle afdelings", "Yonke iminyango", "Makala wohle"], // check zu,st
  "Home": ["Tuis", "Ikhaya", "Hae"],
  "Add": ["Voeg by", "Engeza", "Eketsa"],
  "Remove": ["Verwyder", "Susa", "Tlosa"],
  "Done": ["Klaar", "Kuphelile", "Ho phethile"],
  "Loading...": ["Laai tans...", "Iyalayisha...", "E a laela..."], // check zu,st
  "No machine with that code": ["Geen masjien met daardie kode nie", "Akukho mshini onekhodi enjalo", "Ha ho metjhini e nang le khoutu eo"], // check zu,st
  // states
  "Running": ["Loop", "Iyasebenza", "E sebetsa"],
  "Waiting": ["Wag", "Ilindile", "E emetse"],
  "Stopped": ["Gestop", "Imisiwe", "E emisitsoe"],
  "Down": ["Stukkend", "Iphukile", "E robehile"],
  "Late": ["Laat", "Ikwephuzile", "E liehile"], // check zu
  "Idle": ["Ledig", "Ayisebenzi", "Ha e sebetse"],
  "Paused": ["Gepouseer", "Imiswe okwesikhashana", "E emisitsoe ka nakoana"], // check zu,st
  "Next job": ["Volgende werk", "Umsebenzi olandelayo", "Mosebetsi o latelang"],
  "No job": ["Geen werk", "Alukho umsebenzi", "Ha ho mosebetsi"], // check zu
  "Stopped for": ["Gestop vir", "Imisiwe isikhathi", "E emisitsoe ka"], // check zu,st
  // machine screen
  "Machine": ["Masjien", "Umshini", "Metjhini"],
  "Job": ["Werk", "Umsebenzi", "Mosebetsi"],
  "Product": ["Produk", "Umkhiqizo", "Sehlahisoa"],
  "Customer": ["Kliënt", "Ikhasimende", "Moreki"],
  "Target": ["Teiken", "Okuhlosiwe", "Sepheo"],
  "Made": ["Gemaak", "Okwenziwe", "Tse entsoeng"],
  "Left": ["Oor", "Okusele", "Tse setseng"],
  "Due": ["Verval", "Kumele", "Letsatsi la ho fela"], // check zu,st
  "Heads": ["Koppe", "Amakhanda", "Lihlooho"],
  "Start": ["Begin", "Qala", "Qala"],
  "Set-up": ["Opstelling", "Ukulungisa", "Ho lokisa"],
  "Output": ["Uitset", "Okukhiphiwe", "Tse etsoang"], // check st
  "Stop": ["Stop", "Misa", "Ema"],
  "Reject": ["Afkeur", "Lahla", "Lahla"],
  "Waste": ["Afval", "Imfucuza", "Litšila"],
  "Checks": ["Kontroles", "Hlola", "Hlahloba"],
  "Finish": ["Klaar", "Qeda", "Qetela"],
  "Metres": ["Meter", "Amamitha", "Limithara"],
  "Kilograms": ["Kilogram", "Amakhilogremu", "Dikilograma"],
  "Save": ["Stoor", "Londoloza", "Boloka"],
  "Cancel": ["Kanselleer", "Khansela", "Hlakola"],
  "Saving...": ["Stoor tans...", "Iyalondoloza...", "E a boloka..."],
  "Saved": ["Gestoor", "Kugciniwe", "Ho bolokiloe"],
  "Not saved, try again": ["Nie gestoor nie, probeer weer", "Akugcinwanga, zama futhi", "Ha ho bolokiloe, leka hape"],
  "Your numbers are kept.": ["Jou syfers is behou.", "Izinombolo zakho zigciniwe.", "Dinomoro tsa hao di ntse di le teng."], // check zu,st
  "No connection.": ["Geen verbinding.", "Akukho uxhumano.", "Ha ho khokahano."], // check zu,st
  "Yes": ["Ja", "Yebo", "Ee"], "No": ["Nee", "Cha", "Che"],
  // start
  "Choose the job to start": ["Kies die werk om te begin", "Khetha umsebenzi ozowuqala", "Kgetha mosebetsi oo o tla o qala"], // check st
  "No job is waiting for this machine": ["Geen werk wag vir hierdie masjien nie", "Alukho umsebenzi olindele lo mshini", "Ha ho mosebetsi o emetseng metjhini ena"], // check zu,st
  "Start the job": ["Begin die werk", "Qala umsebenzi", "Qala mosebetsi"],
  "Machine is stopped. Press 'Machine is running again' first.": ["Masjien is gestop. Druk eers 'Masjien loop weer'.", "Umshini umisiwe. Qala uthinte 'Umshini uyasebenza futhi'.", "Metjhini e emisitsoe. Qala o tobetse 'Metjhini e sebetsa hape'."], // check zu,st
  // set-up
  "Sample weight (g)": ["Monstergewig (g)", "Isisindo sesampula (g)", "Boima ba sampole (g)"], // check st
  "Sample length (m)": ["Monsterlengte (m)", "Ubude besampula (m)", "Bolelele ba sampole (m)"], // check st
  "Press start at the first metre and stop at 10 m": ["Druk begin by die eerste meter en stop by 10 m", "Cindezela Qala emitheni yokuqala bese umisa ku-10 m", "Tobetsa Qala ho mithara ea pele, o ame ho 10 m"], // check zu,st
  "Metres run": ["Meter geloop", "Amamitha agijimile", "Limithara tse sebelitseng"], // check zu,st
  "Timer": ["Stophorlosie", "Isikhathi", "Nako"], // check zu,st
  "Reset": ["Herstel", "Setha kabusha", "Qala bocha"], // check st
  "Speed per head": ["Spoed per kop", "Isivinini ngekhanda", "Lebelo ka hlooho"], // check zu,st
  "m per minute": ["m per minuut", "m ngomzuzu", "m ka motsotso"],
  "All heads": ["Alle koppe", "Wonke amakhanda", "Lihlooho tsohle"],
  "Set-up saved. Speed per head:": ["Opstelling gestoor. Spoed per kop:", "Ukulungisa kugciniwe. Isivinini ngekhanda:", "Ho lokisa ho bolokiloe. Lebelo ka hlooho:"], // check zu,st
  "Machine speed": ["Masjienspoed", "Isivinini somshini", "Lebelo la metjhini"], // check st
  "Yarn tension": ["Garingspanning", "Ukuqina kwentambo", "Tshepo ya khoele"], // check zu,st
  "Checked by": ["Gekontroleer deur", "Kuhloliwe ngu", "Ho hlahlobiloe ke"], // check zu,st
  // output
  "Metres made": ["Meter gemaak", "Amamitha enziwe", "Limithara tse entsoeng"],
  "Add metres": ["Voeg meter by", "Engeza amamitha", "Eketsa limithara"],
  "Counter reading": ["Telleruitlesing", "Okufundwa kumkhawulisi", "Palo ea khaontara"], // check zu,st
  "Total on the job": ["Totaal op die werk", "Isamba somsebenzi", "Kakaretso ea mosebetsi"], // check st
  // stop
  "Why did it stop?": ["Hoekom het dit gestop?", "Kungani imisiwe?", "Ke ka lebaka la'ng e emisitsoe?"], // check st
  "Machine is running again": ["Masjien loop weer", "Umshini uyasebenza futhi", "Metjhini e sebetsa hape"], // check st
  "Whole machine": ["Hele masjien", "Wonke umshini", "Metjhini kaofela"],
  "Some heads": ["Sommige koppe", "Amanye amakhanda", "Lihlooho tse ling"],
  "Which heads stopped?": ["Watter koppe het gestop?", "Yimaphi amakhanda amisiwe?", "Ke lihlooho life tse emisitsoeng?"], // check st
  "Head": ["Kop", "Ikhanda", "Hlooho"],
  "Head {} running again": ["Kop {} loop weer", "Ikhanda {} liyasebenza futhi", "Hlooho {} e sebetsa hape"], // check st
  "Stopped for {} min": ["{} min gestop", "Imisiwe imizuzu eyi-{}", "E emisitsoe metsotso e {}"], // check zu,st
  // reject, waste
  "Reject or rework": ["Afkeur of herwerk", "Lahla noma yenza kabusha", "Lahla kapa etsa hape"], // check st
  "Rework": ["Herwerk", "Yenza kabusha", "Etsa hape"], // check st
  "Reason": ["Rede", "Isizathu", "Lebaka"],
  "Note": ["Nota", "Inothi", "Tlhaloso"], // check zu,st
  "Weight (kg)": ["Gewig (kg)", "Isisindo (kg)", "Boima (kg)"],
  "Length (m)": ["Lengte (m)", "Ubude (m)", "Bolelele (m)"],
  "No weight per metre is set, so use kilograms.": ["Geen gewig per meter is gestel nie, gebruik kilogram.", "Asikho isisindo ngemitha, sebenzisa amakhilogremu.", "Ha ho boima ka mithara, sebelisa dikilograma."], // check zu,st
  "Type of waste": ["Soort afval", "Uhlobo lwemfucuza", "Mofuta oa litšila"], // check zu,st
  // checks
  "Nothing is due now": ["Niks is nou nodig nie", "Akukho okudingekayo manje", "Ha ho letho le hlokahalang hona joale"], // check zu,st
  "OK": ["OK", "Kulungile", "Ho lokile"],
  "Not OK": ["Nie OK nie", "Akulungile", "Ha ho lokile"],
  "What is wrong?": ["Wat is verkeerd?", "Kuyini inkinga?", "Ke eng e sa lokang?"], // check st
  "Due at {}": ["Verskuldig om {}", "Kumele ngo-{}", "E tlameha ka {}"], // check zu,st
  // finish
  "Finish the job": ["Voltooi die werk", "Qeda umsebenzi", "Qetela mosebetsi"],
  "Metres made in total": ["Totale meter gemaak", "Isamba samamitha enziwe", "Kakaretso ea limithara tse entsoeng"], // check st
  "Job finished": ["Werk klaar", "Umsebenzi uqediwe", "Mosebetsi o fedile"],
  "Take it to Packing": ["Neem dit na Verpakking", "Yisa ePakeni", "E isetse ho Paka"], // check zu,st
  "Pack": ["Pak", "Pakisha", "Paka"],
  // stop reasons (names from the reasons master)
  "Break down": ["Stukkend", "Iphukile", "E robehile"],
  "Yarn beam run out": ["Garingbalk leeg", "Ibhimu lentambo liphelile", "Beam ea khoele e fedile"], // check zu,st
  "Spandex beam run out": ["Spandex-balk leeg", "Ibhimu le-spandex liphelile", "Beam ea spandex e fedile"], // check zu,st
  "Yarn shortage": ["Garingtekort", "Ukuntuleka kwentambo", "Khaello ea khoele"], // check st
  "Cord shortage": ["Koordtekort", "Ukuntuleka kwentambo", "Khaello ea thapo"], // check zu,st
  "Balance": ["Balans", "Ukulinganisa", "Ho lekanya"],
  "Cleaning": ["Skoonmaak", "Ukuhlanza", "Ho hloekisa"],
  "Changeover": ["Verandering", "Ushintsho", "Phetoho"],
  "Waiting for set-up": ["Wag vir opstelling", "Kulindwe ukulungiswa", "E emetse ho lokisoa"], // check zu,st
  "No operator": ["Geen operateur", "Akukho opharetha", "Ha ho opareitara"],
  "Power cut": ["Kragonderbreking", "Ugesi uphelile", "Motlakase o tlositsoe"], // check zu,st
  "Management stop": ["Bestuurstop", "Ukumiswa yimenenja", "Ho emisoa ke batsamaisi"], // check zu,st
  "Other": ["Ander", "Okunye", "Tse ding"],
  // calls for help, breakdowns and the offline queue (first drafts, check zu,st like the rest)
  "Call": ["Roep", "Biza", "Bitsa"], // check zu,st
  "Call for help": ["Roep hulp", "Cela usizo", "Kopa thuso"], // check zu,st
  "Who do you need?": ["Wie het jy nodig?", "Udinga bani?", "O hloka mang?"], // check zu,st
  "Call sent: {}": ["Oproep gestuur: {}", "Ubizo luthunyelwe: {}", "Pitso e rometsoe: {}"], // check zu,st
  "Saved on this tablet. It will be sent when there is signal.": ["Op hierdie tablet gestoor. Dit word gestuur as daar sein is.", "Kugcinwe kule thebhulethi. Kuzothunyelwa uma kunophawu.", "E bolokiloe ho tablet ena. E tla romelloa ha ho na le letšoao."], // check zu,st
  "Supervisor": ["Toesighouer", "Umphathi", "Motsamaisi"], // check zu,st
  "Maintenance": ["Onderhoud", "Ukulungisa", "Tokiso"], // check zu,st
  "Stores": ["Store", "Isitolo", "Stoa"],
  "Quality": ["Gehalte", "Ikhwalithi", "Boleng"], // check zu,st
  "Yarn out": ["Garing op", "Intambo iphelile", "Khoele e fedile"], // check zu,st
  "Breakdown": ["Onklaar", "Umshini ephukile", "Mochini o senyehile"], // check zu,st
  "What failed?": ["Wat het gefaal?", "Yini ephukile?", "Ke eng e senyehileng?"], // check zu,st
  "Machine is down": ["Masjien is onklaar", "Umshini ephukile", "Mochini o senyehile"], // check zu,st
  "Repaired, machine is working": ["Herstel, masjien werk", "Ilungisiwe, umshini uyasebenza", "E lokisitswe, mochini oa sebetsa"], // check zu,st
  "No signal": ["Geen sein", "Akukho phawu", "Ha ho letšoao"], // check zu,st
  "{} saves are waiting to be sent": ["{} stoor wag om gestuur te word", "{} okugciniwe kuyalindela ukuthunyelwa", "{} tse bolokiloeng li emetse ho romelloa"], // check zu,st
  "1 save is waiting to be sent": ["1 stoor wag om gestuur te word", "1 okugciniwe kuyalindela ukuthunyelwa", "1 e bolokiloeng e emetse ho romelloa"], // check zu,st
  "Try again now": ["Probeer nou weer", "Zama futhi manje", "Leka hape hona joale"], // check zu,st
  "Sending...": ["Stuur...", "Iyathunyelwa...", "E romeloa..."], // check zu,st
  "You can keep working. Saves are kept on this tablet.": ["Jy kan aanhou werk. Alles word op hierdie tablet gestoor.", "Ungaqhubeka usebenza. Konke kugcinwa kule thebhulethi.", "O ka tsoela pele ho sebetsa. Tsohle li bolokiloe ho tablet ena."], // check zu,st
  "Not accepted": ["Nie aanvaar nie", "Akwamukelwanga", "Ha e a amoheloa"], // check zu,st
};

/** t("Hello {}", "Sipho"): the phrase in the chosen language, with the {} filled. */
export function makeT(lang: TLang) {
  const col: 0 | 1 | 2 | -1 = lang === "af" ? 0 : lang === "zu" ? 1 : lang === "st" ? 2 : -1;
  return (en: string, ...args: (string | number)[]) => {
    let s = col !== -1 && T[en] ? T[en][col] : en; let i = 0;
    s = s.replace(/\{\}/g, () => String(args[i++] ?? ""));
    return s;
  };
}
export type TFn = ReturnType<typeof makeT>;
