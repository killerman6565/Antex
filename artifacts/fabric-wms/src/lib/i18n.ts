import { useEffect, useState } from "react";

// Languages for the tablets. The English wording is the key, so a phrase with no translation simply shows in English: nothing is ever blank. A phrase with {} in it is a template (the
// numbers and names are carried across). The Afrikaans, isiZulu and isiXhosa wording is a first draft that a first-language speaker on the factory floor must check before it is relied on:
// they are short, plain phrases and where a loan word is what people actually say on a factory floor (bundle, ticket) it is used.
export type Lang = "en" | "af" | "zu" | "xh";
export const LANGS: { code: Lang; name: string; native: string }[] = [{ code: "en", name: "English", native: "English" }, { code: "af", name: "Afrikaans", native: "Afrikaans" }, { code: "zu", name: "isiZulu", native: "isiZulu" }, { code: "xh", name: "isiXhosa", native: "isiXhosa" }];

// [English, Afrikaans, isiZulu, isiXhosa]
const D: [string, string, string, string][] = [
  ["Hour score", "Uur se telling", "Okwenziwe ihora", "Okwenziwe iyure"], ["How many this hour", "Hoeveel hierdie uur", "Kangaki leli hora", "Zingaphi kule yure"],
  ["Stopped", "Gestop", "Kumile", "Kumile"], ["We are not sewing", "Ons werk nie", "Asithungi", "Asithungi"],
  ["Machine broke", "Masjien gebreek", "Umshini uphukile", "Umatshini uphukile"], ["Call the mechanic", "Bel die werktuigkundige", "Biza umakhenikha", "Biza umakhenikha"],
  ["Bundle ON", "Bundel AAN", "Faka i-bundle emgqeni", "Faka i-bundle emgceni"], ["Bundle OFF", "Bundel AF", "Khipha i-bundle emgqeni", "Khupha i-bundle emgceni"],
  ["Scan a ticket", "Skandeer 'n kaartjie", "Skena ithikithi", "Skena ithikithi"], ["Finished, scan it", "Klaar, skandeer dit", "Kuqediwe, liskene", "Kugqityiwe, kuskene"],
  ["Changeover", "Verandering", "Shintsha isitayela", "Tshintsha isitayile"], ["New job on the line", "Nuwe werk op die lyn", "Umsebenzi omusha emgqeni", "Umsebenzi omtsha emgceni"],
  ["Call someone", "Bel iemand", "Biza othile", "Biza umntu"], ["Supervisor, stores…", "Toesighouer, stoor…", "Umphathi, isitoreji…", "Umphathi, indawo yokugcina…"],
  ["Line board", "Lynbord", "Ibhodi lomugqa", "Ibhodi yomgca"], ["See how we are doing", "Kyk hoe ons vaar", "Bona ukuthi senzeni", "Jonga ukuba senza njani"],
  ["More", "Meer", "Okwengeziwe", "Okungakumbi"], ["The full page", "Die volle bladsy", "Ikhasi eliphelele", "Iphepha elipheleleyo"],
  ["Made today", "Vandag gemaak", "Okwenziwe namuhla", "Okwenziwe namhlanje"], ["About {} an hour", "Omtrent {} 'n uur", "Cishe {} ngehora", "Phantse {} ngeyure"],
  ["Garments made this hour", "Kledingstukke hierdie uur gemaak", "Izingubo ezenziwe leli hora", "Iimpahla ezenziwe kule yure"], ["Save", "Stoor", "Londoloza", "Gcina"], ["Next", "Volgende", "Okulandelayo", "Okulandelayo"],
  ["Only {} of about {}. Why?", "Net {} van omtrent {}. Hoekom?", "{} kuphela, kodwa kufanele kube cishe {}. Kungani?", "{} kuphela, kodwa kufanele kube phantse {}. Kutheni?"],
  ["Why are we stopped?", "Hoekom het ons gestop?", "Kungani simile?", "Kutheni simile?"], ["We are stopped", "Ons het gestop", "Simile", "Simile"],
  ["We are sewing again", "Ons werk weer", "Siyathunga futhi", "Siyathunga kwakhona"], ["{} minutes so far", "{} minute tot nou toe", "{} imizuzu kuze kube manje", "{} imizuzu ukuza kuthi ga ngoku"],
  ["Which machine?", "Watter masjien?", "Yimuphi umshini?", "Ngumatshini ofanele?"], ["{}: what is wrong?", "{}: wat is verkeerd?", "{}: kunani?", "{}: kuthini?"],
  ["Scan the bundle ticket", "Skandeer die bundelkaartjie", "Skena ithikithi le-bundle", "Skena ithikithi le-bundle"], ["Take it off the line", "Haal dit van die lyn af", "Yikhiphe emgqeni", "Yikhuphe emgceni"],
  ["All good", "Alles goed", "Konke kuhle", "Konke kulungile"], ["Some are bad", "Sommige is sleg", "Ezinye azilungile", "Ezinye azilunganga"], ["Count the bad ones", "Tel die slegtes", "Bala ezingalungile", "Bala ezingalunganga"],
  ["How many are bad?", "Hoeveel is sleg?", "Zingaki ezingalungile?", "Zingaphi ezingalunganga?"], ["Bad garments", "Slegte kledingstukke", "Izingubo ezingalungile", "Iimpahla ezingalunganga"],
  ["{} bad. What was wrong?", "{} sleg. Wat was verkeerd?", "{} ezingalungile. Kwakungani?", "{} ezingalunganga. Kwakutheni?"],
  ["Bundle {} is ON the line", "Bundel {} is AAN die lyn", "I-bundle {} isemgqeni", "I-bundle {} isemgceni"], ["Bundle {} was already on", "Bundel {} was reeds aan", "I-bundle {} ibisivele iseMgqeni", "I-bundle {} ibisele isemgceni"],
  ["Bundle {} is OFF: {} good", "Bundel {} is AF: {} goed", "I-bundle {} iphumile: {} ezinhle", "I-bundle {} iphumile: {} ezilungileyo"], ["Bundle {} is OFF: {} good, {} bad", "Bundel {} is AF: {} goed, {} sleg", "I-bundle {} iphumile: {} ezinhle, {} ezingalungile", "I-bundle {} iphumile: {} ezilungileyo, {} ezingalunganga"],
  ["That is not a bundle ticket. Scan the whole ticket.", "Dis nie 'n bundelkaartjie nie. Skandeer die hele kaartjie.", "Lokho akuyona ithikithi le-bundle. Skena lonke ithikithi.", "Eli akulontikiti ye-bundle. Skena lonke ithikithi."],
  ["Scan the whole ticket.", "Skandeer die hele kaartjie.", "Skena lonke ithikithi.", "Skena lonke ithikithi."],
  ["Which job is next?", "Watter werk is volgende?", "Yimuphi umsebenzi olandelayo?", "Ngumsebenzi ofuna ukulandela?"], ["Changeover is running", "Verandering is aan die gang", "Ushintsho luyaqhubeka", "Utshintsho luyaqhubeka"],
  ["We are up to speed", "Ons is op spoed", "Sesihamba ngesivinini esifanele", "Sesihamba ngesantya esifanelekileyo"], ["The new job is running well", "Die nuwe werk loop goed", "Umsebenzi omusha uhamba kahle", "Umsebenzi omtsha uhamba kakuhle"],
  ["Changeover took {} minutes.", "Verandering het {} minute geneem.", "Ushintsho lwathatha imizuzu engu-{}.", "Utshintsho lwathatha imizuzu engama-{}."],
  ["The clock is running. Touch Stopped when you are sewing again.", "Die horlosie loop. Druk Gestop wanneer julle weer werk.", "Iwashi liyahamba. Thinta Kumile uma nithunga futhi.", "Iwotshi iyahamba. Cofa Kumile xa nithunga kwakhona."],
  ["Stopped for {} minutes. Back to work.", "{} minute gestop. Terug aan die werk.", "Kumile imizuzu engu-{}. Buyela emsebenzini.", "Kumile imizuzu engama-{}. Buyela emsebenzini."],
  ["Who do you need?", "Wie het jy nodig?", "Ubani omdingayo?", "Ngubani omdingayo?"], ["Sent. They can see it now.", "Gestuur. Hulle kan dit nou sien.", "Kuthunyelwe. Bangakubona manje.", "Kuthunyelwe. Bangakubona ngoku."],
  ["{} saved for {}", "{} gestoor vir {}", "{} kulondoloziwe ku-{}", "{} kugcinwe ku-{}"], ["{} saved. Thank you.", "{} gestoor. Dankie.", "{} kulondoloziwe. Ngiyabonga.", "{} kugcinwe. Enkosi."],
  ["Which job?", "Watter werk?", "Yimuphi umsebenzi?", "Ngumsebenzi muphi?"], ["Fabric is not issued yet", "Materiaal is nog nie uitgereik nie", "Indwangu ayikakhishwa", "Ilaphu alikakhutshwa"], ["Ask the fabric store", "Vra die materiaalstoor", "Buza esitorejini sendwangu", "Buza kwindawo yelaphu"],
  ["Start cutting", "Begin sny", "Qala ukusika", "Qala ukusika"], ["Finished cutting", "Klaar gesny", "Qedile ukusika", "Ugqibile ukusika"], ["Scan the cut sheet", "Skandeer die snyvel", "Skena iphepha lokusika", "Skena iphepha lokusika"],
  ["{}: cutting started", "{}: sny het begin", "{}: ukusika kuqalile", "{}: ukusika kuqalile"], ["{}: cutting finished", "{}: sny klaar", "{}: ukusika kuphelile", "{}: ukusika kugqityiwe"],
  ["{} took {} min (about {}). Why?", "{} het {} min geneem (omtrent {}). Hoekom?", "{} ithathe imizuzu engu-{} (cishe {}). Kungani?", "{} ithathe imizuzu engama-{} (phantse {}). Kutheni?"],
  ["Issue fabric", "Reik materiaal uit", "Khipha indwangu", "Khupha ilaphu"], ["To a cut sheet", "Aan 'n snyvel", "Kuphepha lokusika", "Kuphepha lokusika"], ["What roll is this?", "Watter rol is dit?", "Yiluphi lolu rola?", "Yiliphi eli rola?"], ["Scan it and see", "Skandeer en kyk", "Liskene ubone", "Liskene ubone"],
  ["Scan the roll", "Skandeer die rol", "Skena irola", "Skena irola"], ["Scan another", "Skandeer nog een", "Skena elinye", "Skena elinye"], ["Take last roll off", "Haal laaste rol af", "Susa irola lokugcina", "Susa irola yokugqibela"], ["Next fabric", "Volgende materiaal", "Indwangu elandelayo", "Ilaphu elilandelayo"],
  ["Issue the fabric", "Reik die materiaal uit", "Khipha indwangu", "Khupha ilaphu"], ["{}: fabric issued", "{}: materiaal uitgereik", "{}: indwangu ikhishiwe", "{}: ilaphu likhutshiwe"],
  ["Machines waiting for you", "Masjiene wat vir jou wag", "Imishini ikulindile", "Oomatshini bakulindile"], ["✅ Nothing is broken", "✅ Niks is stukkend nie", "✅ Akukho okuphukile", "✅ Akukho kuphukileyo"],
  ["What did you do?", "Wat het jy gedoen?", "Wenzeni?", "Wenze ntoni?"], ["Changed the needle", "Naald verander", "Ushintshe inaliti", "Utshintshe inaliti"], ["Adjusted the tension", "Spanning aangepas", "Lungise ukuqina", "Lungise uxinzelelo"], ["Replaced a part", "'n Onderdeel vervang", "Ushintshe ingxenye", "Utshintshe inxalenye"],
  ["Cleaned and oiled", "Skoongemaak en gesmeer", "Kuhlanjululwe kwafakwa uwoyela", "Kucoliwe kwafakwa ioyile"], ["Restarted it", "Weer aangeskakel", "Kuqalwe kabusha", "Kuqaliswe kwakhona"], ["Other repair", "Ander herstel", "Okunye ukulungisa", "Enye ukulungisa"],
  ["{} is fixed. The line is told.", "{} is reggemaak. Die lyn is ingelig.", "{} ilungisiwe. Umugqa uyaziswa.", "{} ilungisiwe. Umgca uyaziswa."],
  ["Waiting at the gate", "Wag by die hek", "Kulindile esangweni", "Kulindile esangweni"], ["Let it go", "Laat dit gaan", "Yiyekele iphume", "Yiyeke iphume"], ["Hold it", "Hou dit terug", "Yibambe", "Yibambe"], ["Do not release", "Moenie vrystel nie", "Ungayikhiphi", "Ungayikhuphi"], ["{} has gone.", "{} is weg.", "{} isihambile.", "{} ihambile."],
  ["Which order are you packing?", "Watter bestelling pak jy?", "Upakela muphi u-oda?", "Upakela muphi u-oda?"], ["Open a new carton", "Maak 'n nuwe karton oop", "Vula ibhokisi elisha", "Vula ibhokisi elitsha"], ["Scan each garment", "Skandeer elke kledingstuk", "Skena yonke impahla", "Skena yonke impahla"],
  ["Close the carton", "Maak die karton toe", "Vala ibhokisi", "Vala ibhokisi"], ["How heavy is the carton?", "Hoe swaar is die karton?", "Lisinda kangakanani ibhokisi?", "Lisinda kangakanani ibhokisi?"], ["Kilograms", "Kilogram", "Amakhilogremu", "Iikhilogram"], ["Carton closed: {} kg", "Karton toe: {} kg", "Ibhokisi livaliwe: {} kg", "Ibhokisi livaliwe: {} kg"],
  ["Scan the bundle ticket", "Skandeer die bundelkaartjie", "Skena ithikithi le-bundle", "Skena ithikithi le-bundle"], ["Minor", "Klein", "Kuncane", "Kuncinci"], ["Major", "Groot", "Kukhulu", "Kukhulu"], ["Critical", "Kritiek", "Kubi kakhulu", "Kubi kakhulu"],
  ["Back", "Terug", "Emuva", "Emva"], ["Home", "Tuis", "Ekhaya", "Ekhaya"], ["Cancel", "Kanselleer", "Khansela", "Rhoxisa"], ["Close", "Maak toe", "Vala", "Vala"], ["Touch to carry on", "Raak om voort te gaan", "Thinta ukuqhubeka", "Cofa ukuqhubeka"],
  ["Who are you?", "Wie is jy?", "Ungubani?", "Ungubani?"], ["Who is working here?", "Wie werk hier?", "Ubani osebenza lapha?", "Ngubani osebenza apha?"], ["Your name", "Jou naam", "Igama lakho", "Igama lakho"], ["Loading…", "Laai tans…", "Iyalayisha…", "Iyalayisha…"],
  ["Scan the ticket", "Skandeer die kaartjie", "Skena ithikithi", "Skena ithikithi"], ["Camera", "Kamera", "Ikhamera", "Ikhamera"], ["Type it", "Tik dit", "Bhala", "Bhala"], ["Scan instead", "Skandeer eerder", "Skena kunalokho", "Skena endaweni yoko"],
  ["Point the camera at the code", "Rig die kamera op die kode", "Khomba ikhamera ekhodini", "Khomba ikhamera kwikhowudi"], ["Nothing here", "Niks hier nie", "Akukho lapha", "Akukho apha"], ["Previous page", "Vorige bladsy", "Ikhasi elidlule", "Iphepha elidlulileyo"], ["Next page", "Volgende bladsy", "Ikhasi elilandelayo", "Iphepha elilandelayo"],
  ["Waiting for fabric", "Wag vir materiaal", "Silindele indwangu", "Silindele ilaphu"], ["Fabric problem", "Materiaalprobleem", "Inkinga yendwangu", "Ingxaki yelaphu"], ["Machine or table problem", "Masjien- of tafelprobleem", "Inkinga yomshini noma yetafula", "Ingxaki yomatshini okanye yetafile"], ["Short of people", "Min mense", "Abantu abambalwa", "Abantu bambalwa"],
  ["Waiting for a table", "Wag vir 'n tafel", "Silindele itafula", "Silindele itafile"], ["Other", "Ander", "Okunye", "Enye"], ["Language", "Taal", "Ulimi", "Ulwimi"], ["Report a safety problem", "Rapporteer 'n veiligheidsprobleem", "Bika inkinga yokuphepha", "Chaza ingxaki yokhuseleko"],
];
// The fabric store tablet wording (receive, issue, labels and the rest), from the Argento store tablet. An empty string means that language is not written yet and the English shows. BMA's own wording above wins when the same phrase is in both.
const D2: [string, string, string, string][] = [
  // generic (from BMA)
  ["Back", "Terug", "Emuva", "Emva"], ["Home", "Tuis", "Ekhaya", "Ekhaya"], ["Cancel", "Kanselleer", "Khansela", "Rhoxisa"], ["Close", "Maak toe", "Vala", "Vala"], ["Touch to carry on", "Raak om voort te gaan", "Thinta ukuqhubeka", "Cofa ukuqhubeka"],
  ["Who are you?", "Wie is jy?", "Ungubani?", "Ungubani?"], ["Who is working here?", "Wie werk hier?", "Ubani osebenza lapha?", "Ngubani osebenza apha?"], ["Your name", "Jou naam", "Igama lakho", "Igama lakho"], ["Loading…", "Laai tans…", "Iyalayisha…", "Iyalayisha…"],
  ["Camera", "Kamera", "Ikhamera", "Ikhamera"], ["Type it", "Tik dit", "Bhala", "Bhala"], ["Scan instead", "Skandeer eerder", "Skena kunalokho", "Skena endaweni yoko"], ["Point the camera at the code", "Rig die kamera op die kode", "Khomba ikhamera ekhodini", "Khomba ikhamera kwikhowudi"],
  ["Nothing here", "Niks hier nie", "Akukho lapha", "Akukho apha"], ["Previous page", "Vorige bladsy", "Ikhasi elidlule", "Iphepha elidlulileyo"], ["Next page", "Volgende bladsy", "Ikhasi elilandelayo", "Iphepha elilandelayo"], ["Language", "Taal", "Ulimi", "Ulwimi"],
  ["Save", "Stoor", "Londoloza", "Gcina"], ["Next", "Volgende", "Okulandelayo", "Okulandelayo"], ["Scan the roll", "Skandeer die rol", "Skena irola", "Skena irola"], ["Scan another", "Skandeer nog een", "Skena elinye", "Skena elinye"],
  ["Take last roll off", "Haal laaste rol af", "Susa irola lokugcina", "Susa irola yokugqibela"], ["Next fabric", "Volgende materiaal", "Indwangu elandelayo", "Ilaphu elilandelayo"], ["Issue the fabric", "Reik die materiaal uit", "Khipha indwangu", "Khupha ilaphu"],
  ["Issue fabric", "Reik materiaal uit", "Khipha indwangu", "Khupha ilaphu"], ["To a cut sheet", "Aan 'n snyvel", "Kuphepha lokusika", "Kuphepha lokusika"], ["{}: fabric issued", "{}: materiaal uitgereik", "{}: indwangu ikhishiwe", "{}: ilaphu likhutshiwe"],
  ["What roll is this?", "Watter rol is dit?", "Yiluphi lolu rola?", "Yiliphi eli rola?"], ["Scan it and see", "Skandeer en kyk", "Liskene ubone", "Liskene ubone"], ["Other", "Ander", "Okunye", "Enye"],
  ["Switch department", "Wissel departement", "Shintsha umnyango", "Tshintsha isebe"], ["Touch the name button at the top and put your name in first.", "Raak eers die naamknoppie bo en sit jou naam in.", "Thinta inkinobho yegama phezulu uqale ngokufaka igama lakho.", "Cofa iqhosha legama ngaphezulu uqale ngokufaka igama lakho."],
  // home
  ["Receive delivery", "Ontvang aflewering", "Emukela ukulethwa kwempahla", "Amkela impahla efikileyo"], ["Count, check, sign", "Tel, kontroleer, teken", "Bala, hlola, sayina", "Bala, jonga, utyikitye"],
  ["Return a roll", "Gee 'n rol terug", "Buyisela irola", "Buyisela irola"], ["Back, flaw, shade, remnant", "Terug, fout, skakering, oorskiet", "", ""],
  ["Deliveries due", "Afleweringe verwag", "Ukulethwa okulindelekile", ""], ["Deliveries due ({})", "Afleweringe verwag ({})", "Ukulethwa okulindelekile ({})", ""], ["What is expected", "Wat verwag word", "Okulindelekile", "Okulindelekileyo"],
  ["Move a roll", "Skuif 'n rol", "Hambisa irola", ""], ["Scan, then the bin", "Skandeer, dan die bak", "Skena, bese ibhini", ""], ["Stock take", "Voorraadopname", "Ukubala isitoko", ""], ["Count a roll", "Tel 'n rol", "Bala irola", "Bala irola"],
  ["Print labels", "Druk etikette", "Phrinta amalebula", "Printa iilebhile"], ["Rolls and bins", "Rolle en bakke", "Amarola namabhini", ""], ["Scan a roll", "Skandeer 'n rol", "Skena irola", "Skena irola"],
  ["Return", "Terug", "Buyisela", "Buyisela"], ["Move", "Skuif", "Hambisa", ""], ["Count", "Tel", "Bala", "Bala"], ["Print label", "Druk etiket", "Phrinta ilebula", "Printa ilebhile"],
  // issue fabric
  ["A cut sheet already made", "'n Snyvel wat reeds gemaak is", "Iphepha lokusika selivele likhona", ""], ["Pick it, then scan the rolls", "Kies dit, skandeer dan die rolle", "Likhethe, bese uskena amarola", ""],
  ["Make a cut sheet", "Maak 'n snyvel", "Enza iphepha lokusika", ""], ["From an order, then scan the rolls", "Van 'n bestelling, skandeer dan die rolle", "Kusuka ku-oda, bese uskena amarola", ""],
  ["Which cut sheet?", "Watter snyvel?", "Yiliphi iphepha lokusika?", ""], ["No cut sheets waiting for fabric", "Geen snyvelle wag vir materiaal nie", "Awekho amaphepha okusika alindele indwangu", ""],
  ["Fabric scanned", "Materiaal geskandeer", "Indwangu eskeniwe", ""], ["needs {} m", "benodig {} m", "idinga {} m", ""], ["{n} roll", "{} rol", "", ""], ["{n} rolls", "{} rolle", "", ""],
  ["Ask the manager", "Vra die bestuurder", "Buza umphathi", ""], ["Scan each roll of {}", "Skandeer elke rol van {}", "Skena sonke amarola e-{}", ""],
  ["No roll for that code", "Geen rol vir daardie kode nie", "Alikho irola kule khodi", ""], ["{} is {}. This needs {}.", "{} is {}. Dit benodig {}.", "", ""],
  ["{} is empty", "{} is leeg", "{} ayinalutho", ""], ["{} is already scanned", "{} is reeds geskandeer", "{} seyiskeniwe kakade", ""], ["{} added ({} m)", "{} bygevoeg ({} m)", "{} yengeziwe ({} m)", ""],
  ["Which order?", "Watter bestelling?", "Yimuphi u-oda?", ""], ["No orders are waiting for fabric", "Geen bestellings wag vir materiaal nie", "Ayikho i-oda elindele indwangu", ""], ["No PO number", "Geen bestelnommer nie", "Ayikho inombolo ye-PO", ""],
  ["{n} units", "{} eenhede", "{} amayunithi", ""], ["due {}", "verwag {}", "kulindelwe {}", ""], ["Order not on the list? Type the order number", "Bestelling nie op die lys nie? Tik die bestelnommer", "I-oda ayikho ohlwini? Bhala inombolo ye-oda", ""],
  ["Order or PO number", "Bestelling- of PO-nommer", "Inombolo ye-oda noma ye-PO", ""], ["{}: how many garments?", "{}: hoeveel kledingstukke?", "{}: zingaki izingubo?", ""], ["Garments on the order", "Kledingstukke op die bestelling", "Izingubo ku-oda", ""],
  ["{}: which fabric?", "{}: watter materiaal?", "{}: yiyiphi indwangu?", ""], ["{}: which colour?", "{}: watter kleur?", "{}: yimuphi umbala?", ""], ["Which fabric?", "Watter materiaal?", "Yiyiphi indwangu?", ""],
  ["Total metres needed", "Totale meter benodig", "Amamitha adingekayo ngokuphelele", ""], ["{n} garments", "{} kledingstukke", "izingubo ezingu-{}", ""], ["Make the cut sheet", "Maak die snyvel", "Enza iphepha lokusika", ""],
  ["The cut sheet is made for this order. Next you scan the rolls to issue.", "Die snyvel word vir hierdie bestelling gemaak. Daarna skandeer jy die rolle om uit te reik.", "Iphepha lokusika lenzelwa lo-oda. Ngokulandelayo uskena amarola ukuze ukhiphe.", ""],
  ["No fabrics are set up", "Geen materiale is opgestel nie", "Azikho izindwangu ezibekiwe", ""],
  // receive a delivery
  ["Which delivery?", "Watter aflewering?", "Yikuphi ukulethwa?", ""], ["No deliveries are expected", "Geen afleweringe word verwag nie", "Akukho ukulethwa okulindelekile", ""], ["The list of deliveries could not be loaded.", "Die lys afleweringe kon nie gelaai word nie.", "Uhlu lokulethwa alukwazanga ukulayishwa.", ""],
  ["Nothing is waiting on the Expected deliveries list. If a delivery has arrived anyway, receive it as an unexpected delivery.", "Niks wag op die lys van verwagte afleweringe nie. As 'n aflewering tog aangekom het, ontvang dit as 'n onverwagte aflewering.", "", ""],
  ["Try again", "Probeer weer", "Zama futhi", "Zama kwakhona"], ["Not on this list? Receive an unexpected delivery", "Nie op hierdie lys nie? Ontvang 'n onverwagte aflewering", "", ""],
  ["Roll {} · {}", "Rol {} · {}", "Irola {} · {}", "Irola {} · {}"], ["Roll {}", "Rol {}", "Irola {}", "Irola {}"], ["expected {} m", "verwag {} m", "kulindelwe {} m", ""], ["Expected {} m", "Verwag {} m", "Kulindelwe {} m", ""],
  ["Metres on the roll", "Meter op die rol", "Amamitha erola", ""], ["Confirm", "Bevestig", "Qinisekisa", "Qinisekisa"], ["Bin {}", "Bak {}", "Ibhini {}", ""], ["Choose the bin", "Kies die bak", "Khetha ibhini", ""],
  ["Did not arrive", "Het nie aangekom nie", "Akufikanga", "Akufikanga"], ["Where does it go?", "Waarheen gaan dit?", "Iya kuphi?", ""], ["Where does the lot go?", "Waarheen gaan die lot?", "Ilothi iya kuphi?", ""], ["no bin", "geen bak", "ayikho ibhini", ""],
  ["Touch to count", "Raak om te tel", "Thinta ukubala", "Cofa ukubala"], ["Next: checks", "Volgende: kontroles", "Okulandelayo: ukuhlola", ""], ["Check the delivery", "Kontroleer die aflewering", "Hlola okulethiwe", ""],
  ["Colour", "Kleur", "Umbala", "Umbala"], ["Shade within each lot", "Skakering binne elke lot", "", ""], ["Width and weight", "Wydte en gewig", "Ububanzi nesisindo", ""], ["Packaging", "Verpakking", "Ukupakisha", ""],
  ["Pass", "Slaag", "", ""], ["Fail", "Druip", "Kwehlulekile", ""], ["Skip", "Slaan oor", "Dlula", ""], ["A fail sends every roll in this delivery to quarantine.", "'n Druip stuur elke rol in hierdie aflewering na kwarantyn.", "", ""],
  ["Photo of each dye lot", "Foto van elke kleurlot", "", ""], ["Fold a piece of the lot onto a card and photograph it. You can skip this.", "Vou 'n stukkie van die lot op 'n kaart en neem 'n foto daarvan. Jy kan dit oorslaan.", "", ""],
  ["Lot {}", "Lot {}", "Ilothi {}", "Ilothi {}"], ["lot {}", "lot {}", "ilothi {}", "ilothi {}"], ["no lot number", "geen lotnommer", "alikho inombolo yelothi", ""], ["Sending the photo…", "Stuur die foto…", "", ""], ["Photo added. Touch to retake.", "Foto bygevoeg. Raak om weer te neem.", "", ""],
  ["Touch to take the photo", "Raak om die foto te neem", "Thinta ukuthatha isithombe", "Cofa ukuthatha ifoto"], ["Next: signatures", "Volgende: handtekeninge", "", ""], ["Guard and manager sign", "Wag en bestuurder teken", "", ""],
  ["Guard", "Wag", "Unogada", ""], ["Manager", "Bestuurder", "Umphathi", "Umphathi"], ["Receive the delivery", "Ontvang die aflewering", "Emukela ukulethwa", ""],
  ["Print the roll labels", "Druk die rol-etikette", "Phrinta amalebula amarola", ""], ["Print the labels", "Druk die etikette", "Phrinta amalebula", "Printa iilebhile"], ["Done", "Klaar", "Kuqediwe", "Kugqityiwe"],
  ["{} received", "{} ontvang", "{} emukelwe", ""], ["{} received. The rolls are in quarantine.", "{} ontvang. Die rolle is in kwarantyn.", "", ""],
  ["Pick from the list", "Kies uit die lys", "Khetha ohlwini", ""], ["Scan the bin label", "Skandeer die bak se etiket", "Skena ilebula yebhini", ""], ["No bin called {}", "Geen bak genaamd {}", "Alikho ibhini elibizwa {}", ""], ["No bins set up", "Geen bakke opgestel nie", "Awekho amabhini abekiwe", ""], ["empty", "leeg", "ayinalutho", ""],
  // unexpected delivery
  ["Who is the delivery from?", "Van wie af is die aflewering?", "Ukulethwa kuvela kubani?", ""], ["Another supplier", "'n Ander verskaffer", "Omunye umphakeli", ""], ["Type the name", "Tik die naam", "Bhala igama", "Bhala igama"],
  ["Supplier name", "Verskaffer se naam", "Igama lomphakeli", ""], ["Supplier", "Verskaffer", "Umphakeli", ""], ["{}: delivery note", "{}: afleweringsnota", "", ""], ["Delivery note number", "Afleweringsnotanommer", "", ""], ["No delivery note", "Geen afleweringsnota", "", ""],
  ["Space", "Spasie", "Isikhala", ""], ["Delete the last letter", "Vee die laaste letter uit", "Susa uhlamvu lokugcina", ""], ["Lot number on the label", "Lotnommer op die etiket", "Inombolo yelothi elebulini", ""], ["{}: lot number", "{}: lotnommer", "{}: inombolo yelothi", ""], ["No lot number", "Geen lotnommer", "Alikho inombolo yelothi", ""],
  ["How many rolls in this lot?", "Hoeveel rolle in hierdie lot?", "Amarola amangaki kule lothi?", ""], ["Same metres for all", "Dieselfde meter vir almal", "Amamitha afanayo kuwo wonke", ""], ["Copy the first roll", "Kopieer die eerste rol", "Kopisha irola lokuqala", ""], ["Next: bin", "Volgende: bak", "Okulandelayo: ibhini", ""],
  ["{} · not expected", "{} · nie verwag nie", "{} · akulindelekile", ""], ["No rolls yet. Add the first one.", "Nog geen rolle nie. Voeg die eerste een by.", "Awekho amarola okwamanje. Engeza elokuqala.", ""], ["Remove this roll", "Verwyder hierdie rol", "Susa leli rola", ""],
  ["New fabric", "Nuwe materiaal", "Indwangu entsha", ""], ["Same fabric again", "Dieselfde materiaal weer", "Indwangu efanayo futhi", ""],
  // return, move, count, approval
  ["Scan the roll to return", "Skandeer die rol om terug te gee", "Skena irola ukulibuyisela", ""], ["{} · why is it coming back?", "{} · hoekom kom dit terug?", "", ""], ["Back to stock", "Terug in voorraad", "Buyela esitokweni", ""], ["Balance given back", "Saldo teruggegee", "", ""],
  ["Fabric flaw", "Materiaalfout", "", ""], ["To quarantine", "Na kwarantyn", "", ""], ["Shading issue", "Skakeringsprobleem", "", ""], ["Remnant", "Oorskiet", "", ""], ["Written off as a remnant", "As oorskiet afgeskryf", "", ""], ["Metres", "Meter", "Amamitha", ""],
  ["Scan the roll to move", "Skandeer die rol om te skuif", "", ""], ["{} is in {}. Where to?", "{} is in {}. Waarheen?", "", ""], ["{} moved to {}", "{} verskuif na {}", "", ""], ["Scan the roll to count", "Skandeer die rol om te tel", "Skena irola ukulibala", ""],
  ["Metres left on the roll", "Meter oor op die rol", "", ""], ["The system says {} m", "Die stelsel sê {} m", "", ""], ["Save count", "Stoor telling", "", ""],
  ["A manager must approve", "'n Bestuurder moet goedkeur", "Umphathi kumele avume", ""], ["These rolls mix lots or shades. ", "Hierdie rolle meng lotte of skakerings. ", "", ""], ["There is {} m more fabric than the cut needs.", "Daar is {} m meer materiaal as wat die sny nodig het.", "", ""],
  ["Manager's name", "Bestuurder se naam", "Igama lomphathi", ""], ["How many extra units?", "Hoeveel ekstra eenhede?", "", ""], ["Who at the customer approved, and their reference", "Wie by die kliënt het goedgekeur, en hul verwysing", "", ""],
  ["Keep as a remnant", "Hou as oorskiet", "", ""], ["Cut extra units", "Sny ekstra eenhede", "", ""], ["Use for rework", "Gebruik vir herwerk", "", ""], ["Approve and issue", "Keur goed en reik uit", "", ""],
  // print labels
  ["Roll labels", "Rol-etikette", "Amalebula amarola", ""], ["Heat transfer labels", "Hitte-oordrag-etikette", "", ""], ["Bin labels", "Bak-etikette", "Amalebula amabhini", ""], ["Bin stock cards", "Bak-voorraadkaarte", "", ""], ["Which rolls?", "Watter rolle?", "Yimaphi amarola?", ""],
  ["A delivery", "'n Aflewering", "Ukulethwa", ""], ["All its rolls", "Al sy rolle", "Wonke amarola alo", ""], ["A dye lot", "'n Kleurlot", "", ""], ["All rolls of one lot", "Alle rolle van een lot", "", ""], ["Pick from stock", "Kies uit voorraad", "Khetha esitokweni", ""],
  ["Select many, or all", "Kies baie, of almal", "Khetha amaningi, noma wonke", ""], ["Scan rolls", "Skandeer rolle", "Skena amarola", ""], ["One after another", "Een na die ander", "Linye emva kwelinye", ""], ["Which dye lot?", "Watter kleurlot?", "", ""], ["No rolls in stock", "Geen rolle in voorraad nie", "", ""],
  ["Pick the rolls", "Kies die rolle", "Khetha amarola", ""], ["Select all", "Kies almal", "Khetha konke", ""], ["Clear all", "Vee almal uit", "Sula konke", ""], ["Clear", "Vee uit", "Sula", ""], ["Scan the rolls to print", "Skandeer die rolle om te druk", "", ""], ["Scan each roll label", "Skandeer elke rol se etiket", "", ""],
  ["Labels to print", "Etikette om te druk", "Amalebula okufanele aphrintwe", ""], ["Take last one off", "Haal die laaste een af", "Susa elokugcina", ""], ["No deliveries received yet", "Nog geen afleweringe ontvang nie", "", ""], ["All bins with stock", "Alle bakke met voorraad", "", ""],
  ["One card for each", "Een kaart vir elk", "", ""], ["One bin", "Een bak", "Ibhini elilodwa", ""], ["Scan it or pick it", "Skandeer dit of kies dit", "", ""], ["Which bin?", "Watter bak?", "Yimuphi ibhini?", ""],
  ["overdue, was {}", "agterstallig, was {}", "", ""], ["no date", "geen datum", "", ""],
];
const exact = new Map<string, [string, string, string]>(); const templates: { re: RegExp; tgt: [string, string, string] }[] = [];
// {} stands for any text, {n} for a number only (so "{n} roll" never catches "No roll").
for (const [en, af, zu, xh] of [...D2, ...D]) if (!en.includes("{")) exact.set(en, [af, zu, xh]);
for (const [en, af, zu, xh] of [...D, ...D2]) {
  if (en.includes("{")) templates.push({ re: new RegExp("^" + en.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\}/g, "(.+?)").replace(/\{n\}/g, "(\\d+)") + "$"), tgt: [af, zu, xh] });
}
const IDX: Record<Exclude<Lang, "en">, number> = { af: 0, zu: 1, xh: 2 };
/** The text in the chosen language, or the English if there is no wording for it. */
export function tr(text: string, lang: Lang): string {
  if (lang === "en" || !text) return text;
  const i = IDX[lang as Exclude<Lang, "en">];
  const e = exact.get(text); if (e && e[i]) return e[i];
  for (const t of templates) { const m = text.match(t.re); if (m && t.tgt[i]) { let k = 0; return t.tgt[i].replace(/\{\}/g, () => m[++k] ?? ""); } }
  return text;
}

const KEY = "bma-lang"; const EVT = "bma-lang-change";
export const getLang = (): Lang => { try { const v = localStorage.getItem(KEY); return v === "af" || v === "zu" || v === "xh" ? v : "en"; } catch { return "en"; } };
export const setLang = (l: Lang) => { try { localStorage.setItem(KEY, l); } catch { /* not kept */ } window.dispatchEvent(new Event(EVT)); };
/** The language of this tablet and a function that translates with it. Every screen using it re-draws when the language is changed. */
export function useLang(): { lang: Lang; t: (s: string) => string } {
  const [lang, set] = useState<Lang>(getLang());
  useEffect(() => { const f = () => set(getLang()); window.addEventListener(EVT, f); return () => window.removeEventListener(EVT, f); }, []);
  return { lang, t: (s: string) => tr(s, lang) };
}
