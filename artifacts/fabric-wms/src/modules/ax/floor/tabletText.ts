import { say } from "@/lib/words";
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
  "Stop at": ["Stop by", "Misa ku-", "Emisa ho"], // check
  "whole order line": ["hele bestellyn", "umugqa we-oda wonke", "mola oohle wa taelo"], // check
  "Left": ["Oor", "Okusele", "Tse setseng"],
  "Due": ["Verval", "Kumele", "Letsatsi la ho fela"], // check zu,st
  "Heads": ["Koppe", "Amakhanda", "Lihlooho"],
  "Start": ["Begin", "Qala", "Qala"],
  "Set-up": ["Opstelling", "Ukulungisa", "Ho lokisa"],
  "Output": ["Uitset", "Okukhiphiwe", "Tse etsoang"], // check st
  "Stop": ["Stop", "Misa", "Ema"],
  "Reject": ["Afkeur", "Lahla", "Lahla"],
  "Waste": ["Afval", "Imfucuza", "Litšila"],
  "Yarn left over": ["Garing wat oor is", "Intambo esele", "Khoele e setseng"], // check zu,st
  "Weigh what is left and give it back. Leave empty if nothing is left.": ["Weeg wat oor is en gee dit terug. Los dit leeg as niks oor is nie.", "Kala okusele ukubuyise. Shiya kungenalutho uma kungasele lutho.", "Lekanya se setseng u se khutlise. Siea ho se na letho haeba ho se na se setseng."], // check zu,st
  "{} kg issued": ["{} kg uitgereik", "{} kg okukhishiwe", "{} kg e fanoeng"], // check zu,st
  "Rejects this week": ["Afkeur hierdie week", "Okulahliwe kuleli viki", "Tse lahliloeng bekeng ena"], // check zu,st
  "Reject target": ["Afkeurteiken", "Umgomo wokulahlwa", "Sepheo sa ho lahla"], // check zu,st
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
  "Enter the number": ["Tik die getal in", "Faka inombolo", "Kenya nomoro"], // check af,zu,st
  "PASS": ["SLAAG", "KUPHUMELELE", "E FETILE"], // check af,zu,st
  "FAIL": ["DRUIP", "KWEHLULEKILE", "E HLOLEHILE"], // check af,zu,st
  "Measure again": ["Meet weer", "Kala futhi", "Metha hape"], // check af,zu,st
  "First reading": ["Eerste lesing", "Isilinganiso sokuqala", "Tekanyo ya pele"], // check af,zu,st
  "Aim": ["Mikpunt", "Inhloso", "Sepheo"], // check af,zu,st
  "Limits": ["Perke", "Imikhawulo", "Meedi"], // check af,zu,st
  "Save with reason": ["Stoor met rede", "Londoloza nesizathu", "Boloka ka lebaka"], // check af,zu,st
  "Hold the job": ["Hou die werk terug", "Misa umsebenzi", "Emisa mosebetsi"], // check af,zu,st
  "Saved: within limits": ["Gestoor: binne perke", "Kulondoloziwe: ngaphakathi kwemikhawulo", "Ho bolokilwe: ka hara meedi"], // check af,zu,st
  "Saved. A problem report was opened.": ["Gestoor. 'n Probleemverslag is oopgemaak.", "Kulondoloziwe. Kuvulwe umbiko wenkinga.", "Ho bolokilwe. Ho butswe tlaleho ya bothata."], // check af,zu,st
  "Key in the number": ["Tik die getal in", "Faka inombolo", "Kenya nomoro"], // check af,zu,st
  "Overdue": ["Agterstallig", "Sekwedlule isikhathi", "E fetile nako"], // check af,zu,st
  "Print run label": ["Druk loopetiket", "Phrinta ilebula yokugijima", "Hatisa lebole ya tshebetso"], // check af,zu,st
  // finish
  "Finish the job": ["Voltooi die werk", "Qeda umsebenzi", "Qetela mosebetsi"],
  "Metres made in total": ["Totale meter gemaak", "Isamba samamitha enziwe", "Kakaretso ea limithara tse entsoeng"], // check st
  "Metres of machine": ["Masjienmeter", "Amamitha omshini", "Limithara tsa mochine"], // check zu,st
  "Metres of machine in total": ["Totale masjienmeter", "Isamba samamitha omshini", "Kakaretso ea limithara tsa mochine"], // check zu,st
  "of tape": ["band", "ze-tape", "tsa theipi"], // check zu,st
  "tapes": ["bande", "ama-tape", "ditheipi"], // check zu,st
  "Set-up kept on this tablet. It sends when the signal is back.": ["Opstelling op hierdie tablet gebêre. Dit stuur wanneer die sein terug is.", "Ukusetha kugciniwe kuleli thebhulethi. Kuzothunyelwa lapho isiginali ibuya.", "Ho seta ho bolokiloe theboleteng ena. Ho tla romelloa ha letshwao le khutla."], // check zu,st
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
  "Changeover to {}: {} min": ["Oorskakeling na {}: {} min", "Ukushintshela ku-{}: {} imiz", "Phetoho ho {}: {} mets"], // check af,zu,st
  "Restarting {}: {} min": ["Begin weer {}: {} min", "Iqala futhi {}: {} imiz", "E qala hape {}: {} mets"], // check zu,st
  "Changeover took {} min": ["Oorskakeling het {} min geneem", "Ushintsho luthathe imiz engu-{}", "Phetoho e nkile metsotso e {}"], // check zu,st
  "Target {} min": ["Teiken {} min", "Inhloso imiz {}", "Sepheo metsotso e {}"], // check zu,st
  "Setting up": ["Besig om op te stel", "Iyalungiswa", "E a lokisoa"], // check zu,st
  "Start set-up": ["Begin opstel", "Qala ukulungisa", "Qala ho lokisa"], // check zu,st
  "Why is it taking long?": ["Waarom neem dit lank?", "Kungani kuthatha isikhathi?", "Ke hobane eng e nka nako?"], // check zu,st
  "Waiting for a setter": ["Wag vir 'n opsteller", "Kulindwe umlungisi", "Ho emetsoe mohlophisi"], // check zu,st
  "Waiting for yarn or a beam": ["Wag vir garing of 'n boom", "Kulindwe intambo noma i-beam", "Ho emetsoe khoele kapa beam"], // check zu,st
  "Set-up trouble, adjusting": ["Probleem met opstel, verstel", "Inkinga yokulungisa, kuyalungiswa", "Bothata ba ho lokisa, ho fetoloa"], // check zu,st
  "Machine fault": ["Masjienfout", "Iphutha lomshini", "Phoso ea metjhini"], // check zu,st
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
  // reject reasons, waste types and breakdown causes (draft)
  "Planned maintenance": ["Beplande instandhouding", "Ukulungiswa okuhlelwe kusengaphambili", "Tlhokomelo e hlophisitsoeng"], // check zu,st
  "Wavey": ["Golwend", "Kunamagagasi", "E na le maqhubu"], // check zu,st
  "Double yarn": ["Dubbele garing", "Intambo ephindiwe", "Khoele e habeli"], // check zu,st
  "Missing rubber": ["Rubber ontbreek", "Irabha ayikho", "Rabara e haelloa"], // check zu,st
  "Missing weft": ["Inslag ontbreek", "Intambo yokuluka ayikho", "Weft e haelloa"], // check zu,st
  "Rubber knots": ["Rubberknope", "Amafindo erabha", "Mafito a rabara"], // check zu,st
  "Dirty": ["Vuil", "Kunodoti", "E litšila"], // check zu,st
  "Line centre": ["Lynmidde", "Umugqa maphakathi", "Moleng o bohareng"], // check zu,st
  "Broken end": ["Gebreekte end", "Isiphetho esiphukile", "Qetello e robehileng"], // check zu,st
  "Wrong width": ["Verkeerde wydte", "Ububanzi obungalungile", "Bophara bo fosahetseng"], // check zu,st
  "Colour fault": ["Kleurfout", "Iphutha lombala", "Phoso ea 'mala"], // check zu,st
  "Short length": ["Te kort", "Ubude obufushane", "Bolelele bo bokhutšoanyane"], // check zu,st
  "Hairy": ["Harig", "Kunoboya", "E na le boya"], // check zu,st
  "Weight out": ["Gewig verkeerd", "Isisindo asilungile", "Boima bo fosahetse"], // check zu,st
  "Beam row": ["Balkry", "Umugqa webhimu", "Mothalo oa beam"], // check zu,st
  "Weft": ["Inslag", "Ukuluka", "Weft"], // check zu,st
  "Warping": ["Skeerwerk", "Ukuhlela ama-warp", "Ho lokisa warp"], // check zu,st
  "Bobbins": ["Spoele", "Ama-bobbin", "Li-bobbin"], // check zu,st
  "Spandex tail": ["Spandex-stert", "Umsila we-spandex", "Mohatla oa spandex"], // check zu,st
  "Yarn ends": ["Garingente", "Imisila yentambo", "Mehatla ea khoele"], // check zu,st
  "Needle broken": ["Naald gebreek", "Inalithi iphukile", "Nale e robehile"], // check zu,st
  "Latch or hook worn": ["Knip of haak verslyt", "Ihuku noma i-latch elilimele", "Haka kapa latch e tsofetse"], // check zu,st
  "Yarn feed fault": ["Garingtoevoerfout", "Iphutha lokondla intambo", "Phoso ea phepelo ea khoele"], // check zu,st
  "Rubber or spandex feed fault": ["Rubber- of spandex-toevoerfout", "Iphutha lokondla irabha noma i-spandex", "Phoso ea phepelo ea rabara kapa spandex"], // check zu,st
  "Bar or cam fault": ["Stang- of nokfout", "Iphutha lebha noma lekhamu", "Phoso ea bar kapa cam"], // check zu,st
  "Motor or drive fault": ["Motor- of aandrywingfout", "Iphutha lemoto noma lokushayela", "Phoso ea motor kapa drive"], // check zu,st
  "Electrical fault": ["Elektriese fout", "Iphutha likagesi", "Phoso ea motlakase"], // check zu,st
  "Lubrication or wear": ["Smering of slytasie", "Ukuthambisa noma ukuguga", "Ho tlotsa kapa ho tsofala"], // check zu,st
  "Air or pneumatic": ["Lug of pneumaties", "Umoya noma i-pneumatic", "Moea kapa pneumatic"], // check zu,st
  "Safety guard or sensor": ["Veiligheidskerm of sensor", "Isivikelo noma inzwa", "Sesireletsi kapa sensor"], // check zu,st
  "Broken warp thread": ["Gebreekte skeerdraad", "Intambo ye-warp ephukile", "Khoele ea warp e robehileng"], // check zu,st
  "Broken weft": ["Gebreekte inslag", "Ukuluka okuphukile", "Weft e robehileng"], // check zu,st
  "Needle or hook broken": ["Naald of haak gebreek", "Inalithi noma ihuku liphukile", "Nale kapa haka e robehile"], // check zu,st
  "Reed or heddle damage": ["Kam- of lisbeskadiging", "Umonakalo we-reed noma i-heddle", "Tšenyo ea reed kapa heddle"], // check zu,st
  "Weft carrier fault": ["Inslagdraerfout", "Iphutha lomthwali wokuluka", "Phoso ea mothwari oa weft"], // check zu,st
  "Gear or chain fault": ["Rat- of kettingfout", "Iphutha legiya noma iketanga", "Phoso ea gear kapa ketane"], // check zu,st
  "Spindle fault": ["Spilfout", "Iphutha le-spindle", "Phoso ea spindle"], // check zu,st
  "Horn gear or carrier worn": ["Horingrat of draer verslyt", "I-horn gear noma isithwali silimele", "Horn gear kapa mothwari o tsofetse"], // check zu,st
  "Bobbin brake or spring": ["Spoelrem of veer", "Ibhuleki noma isipringi se-bobbin", "Boraka kapa selikalikoe sa bobbin"], // check zu,st
  "Stop motion fault": ["Stopbewegingfout", "Iphutha le-stop motion", "Phoso ea stop motion"], // check zu,st
  // set-up sheet field names and department names (draft)
  "Knitting": ["Breiwerk", "Ukuboha", "Ho tlama"], // check zu,st
  "Weaving": ["Weefwerk", "Ukuluka", "Ho loha"], // check zu,st
  "Braiding": ["Vlegwerk", "Ukuluka intambo", "Ho loka"], // check zu,st
  "School cord": ["Skoolkoord", "Intambo yesikole", "Thapo ea sekolo"], // check zu,st
  "Decor": ["Dekor", "Ukuhlobisa", "Mahabo"], // check zu,st
  "Article": ["Artikel", "Impahla", "Sehlahisoa"], // check zu,st
  "Bar directions": ["Stangrigtings", "Izinkomba zebha", "Litsela tsa bar"], // check zu,st
  "Beam counts and lengths": ["Balktellings en lengtes", "Ukubalwa nobude bamabhimu", "Palo le bolelele ba beam"], // check zu,st
  "Bobbins per colour": ["Spoele per kleur", "Ama-bobbin ngombala", "Li-bobbin ka 'mala"], // check zu,st
  "Colour codes (P numbers)": ["Kleurkodes (P-nommers)", "Amakhodi ombala (izinombolo ze-P)", "Likhoutu tsa 'mala (linomoro tsa P)"], // check zu,st
  "Colours by head": ["Kleure per kop", "Imibala ngekhanda", "Mebala ka hlooho"], // check zu,st
  "Ends (tapes across the machine)": ["Ente (bande oor die masjien)", "Izihloko (amatheyipi emshinini)", "Mehatla (litheipi mochining)"], // check zu,st
  "Ends per spindle": ["Ente per spil", "Izihloko ngesipindili", "Mehatla ka spindle"], // check zu,st
  "Finish time": ["Eindtyd", "Isikhathi sokuphela", "Nako ea ho fela"], // check zu,st
  "Gauge or setting": ["Maat of instelling", "Isilinganisi noma izilungiselelo", "Tekanyo kapa tlhophiso"], // check zu,st
  "Gear A": ["Rat A", "Igiya A", "Gear A"], // check zu,st
  "Gear B": ["Rat B", "Igiya B", "Gear B"], // check zu,st
  "Gear C": ["Rat C", "Igiya C", "Gear C"], // check zu,st
  "Metres per spindle": ["Meter per spil", "Amamitha ngesipindili", "Limithara ka spindle"], // check zu,st
  "Needles": ["Naalde", "Izinalithi", "Linale"], // check zu,st
  "Pick gear A": ["Inslagrat A", "Igiya lokuluka A", "Gear ea pick A"], // check zu,st
  "Pick gear B": ["Inslagrat B", "Igiya lokuluka B", "Gear ea pick B"], // check zu,st
  "Pick setting": ["Inslaginstelling", "Izilungiselelo zokuluka", "Tlhophiso ea pick"], // check zu,st
  "Piece weight (g per metre)": ["Stukgewig (g per meter)", "Isisindo sesicucu (g ngemitha)", "Boima ba sekotwana (g ka mithara)"], // check zu,st
  "Plies": ["Lae", "Izingqimba", "Likarolo"], // check zu,st
  "Position": ["Posisie", "Indawo", "Sebaka"], // check zu,st
  "Rubber gauge": ["Rubbermaat", "Isilinganisi serabha", "Tekanyo ea rabara"], // check zu,st
  "Run speed (m per minute)": ["Loopspoed (m per minuut)", "Isivinini sokugijima (m ngomzuzu)", "Lebelo la ho matha (m ka motsotso)"], // check zu,st
  "Sample approved by": ["Monster goedgekeur deur", "Isampula iphasiswe ngu", "Sampole e amohetsoe ke"], // check zu,st
  "Set up by": ["Opgestel deur", "Kusethwe ngu", "E hlophisitsoe ke"], // check zu,st
  "Start time": ["Begintyd", "Isikhathi sokuqala", "Nako ea ho qala"], // check zu,st
  "Stretch": ["Rek", "Ukunweba", "Ho otlolla"], // check zu,st
  "Twist": ["Draai", "Ukusonga", "Ho kobeha"], // check zu,st
  "Weft gear A": ["Inslagrat A", "Igiya lokuluka A", "Gear ea weft A"], // check zu,st
  "Weft gear B": ["Inslagrat B", "Igiya lokuluka B", "Gear ea weft B"], // check zu,st
  "Yarn to issue": ["Garing om uit te gee", "Intambo yokukhipha", "Khoele e lokelang ho fanoa"], // check zu,st
  // E2 (30 December): first drafts, to be read by a first-language speaker with the rest
  "job": ["werk", "umsebenzi", "mosebetsi"], // check zu,st
  "How many metres": ["Hoeveel meter", "Amamitha amangaki", "Dimithara tse kae"], // check zu,st
  "Speed": ["Spoed", "Isivinini", "Lebelo"],
  "Tap": ["Tik", "Thinta", "Tobetsa"], // check zu,st
  "Job started": ["Werk begin", "Umsebenzi uqalile", "Mosebetsi o qadile"], // check st
  "Running again": ["Loop weer", "Uyasebenza futhi", "O sebetsa hape"], // check zu,st
  "Pick the reason": ["Kies die rede", "Khetha isizathu", "Khetha lebaka"],
  "It is broken: call the workshop": ["Dit is stukkend: bel die werkswinkel", "Iphukile: biza iwekshophu", "E robehile: bitsa wekshopo"], // check zu,st
  "Calls the workshop": ["Bel die werkswinkel", "Ibiza iwekshophu", "E bitsa wekshopo"], // check zu,st
  "Used here lately": ["Onlangs hier gebruik", "Kusetshenziswe lapha maduze", "E sebedisitsoe mona haufinyane"], // check zu,st
  "This stops the machine and calls the workshop.": ["Dit stop die masjien en bel die werkswinkel.", "Lokhu kumisa umshini futhi kubize iwekshophu.", "Sena se emisa metjhini mme se bitsa wekshopo."], // check zu,st
  "Saved. The workshop has been called.": ["Gestoor. Die werkswinkel is gebel.", "Kugciniwe. Iwekshophu ibizwe.", "Ho bolokiloe. Wekshopo e bitsitsoe."], // check zu,st
  "Set-up saved. Speed:": ["Opstelling gestoor. Spoed:", "Ukusetha kugciniwe. Isivinini:", "Tlhophiso e bolokiloe. Lebelo:"], // check zu,st
  "Kept on this tablet. It sends when the signal is back.": ["Op hierdie tablet gehou. Dit stuur wanneer die sein terug is.", "Kugcinwe kule thebulethi. Kuzothunyelwa uma isignali isibuyile.", "E bolokiloe tabletong ena. E tla romelloa ha letshwao le khutla."], // check zu,st
  "Scan your badge": ["Skandeer jou kaart", "Skena ibheji lakho", "Skena beije ya hao"], // check zu,st
  "Or type your clock number": ["Of tik jou klokkaartnommer", "Noma uthayiphe inombolo yewashi lakho", "Kapa o ngole nomoro ya hao ya oloki"], // check zu,st
  "That badge is not on the list. Ask your supervisor.": ["Daardie kaart is nie op die lys nie. Vra jou toesighouer.", "Lelo bheji alikho ohlwini. Buza umphathi wakho.", "Beije eo ha e lethathamong. Botsa molaoli oa hao."], // check zu,st
  "No machines have been given to you yet. The busy ones are first.": ["Nog geen masjiene aan jou gegee nie. Die besige masjiene is eerste.", "Awukanikezwa mishini okwamanje. Esebenzayo iza kuqala.", "Ha o so fuoe metjhini. E sebetsang e tla pele."], // check zu,st
};

/** t("Hello {}", "Sipho"): the phrase in the chosen language, with the {} filled. */
export function makeT(lang: TLang) {
  const col: 0 | 1 | 2 | -1 = lang === "af" ? 0 : lang === "zu" ? 1 : lang === "st" ? 2 : -1;
  return (en: string, ...args: (string | number)[]) => {
    let s = col !== -1 && T[en] ? T[en][col] : en; let i = 0;
    if (col === -1 || !T[en]) s = say(s); // Antex's own words, on the English screens
    s = s.replace(/\{\}/g, () => String(args[i++] ?? ""));
    return s;
  };
}
export type TFn = ReturnType<typeof makeT>;
