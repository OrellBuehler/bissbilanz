<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
	import Study from '$lib/components/help/Study.svelte';
</script>

<h2>So findest du dich zurecht</h2>
<p>
	Die <strong>Einblicke</strong> zeigen, wie du isst, wie sich dein Gewicht entwickelt, wie du
	schläfst und wie das alles zusammenhängt. In den Apps heissen sie <strong>Auswertungen</strong>.
</p>

<HelpShot
	name="insights"
	alt="Die Auswertungen mit Zeitraum, Tabs und den Trends der letzten 30 Tage"
	marks={['range', 'tabs', 'collapse']}
>
	<li>
		<strong>Zeitraum.</strong> Die letzten 7, 30 oder 90 Tage, für die ganze Seite.
	</li>
	<li>
		<strong>Tabs.</strong> Zuerst eine Übersicht, dann Ernährung, Gewicht und Schlaf im Detail.
	</li>
	<li>
		<strong>Titel eines Bereichs.</strong> Tippe darauf, um zuzuklappen, was du nicht brauchst.
	</li>
</HelpShot>

<h2>Eine Karte lesen</h2>
<p>
	Die meisten Karten sagen erst etwas, wenn du regelmässig erfasst, und die zu Gewicht und Schlaf
	brauchen Messungen und Nächte. Eine Karte mit zwei Tagen dahinter zeigt Zufall, kein Muster. Gib
	ihr ein paar Wochen. Sagt eine Karte, dass zwei Dinge zusammen auftreten, heisst das nicht, dass
	das eine das andere bewirkt.
</p>

<h2 class="flex items-center gap-2">
	Eine Karte auf Heute anheften
	<Badge variant="outline">Web</Badge>
</h2>
<p>
	Eine Karte schaust du oft an? Tippe auf ihre Stecknadel, und sie erscheint auf Heute. Du kannst
	bis zu sechs anheften.
</p>

<h2>Vitamine und Mineralstoffe</h2>
<p>
	Die <strong>Nährstoff-Versorgung</strong> vergleicht, was du isst, mit empfohlenen Mengen. Mit
	welchen, bestimmst du in den Einstellungen unter <strong>Referenzwerte</strong>: mit denen der
	USA, der Schweiz oder mit deinen eigenen. Bei vielen Lebensmitteln stehen Vitamine und
	Mineralstoffe nicht auf der Packung. Ist zu viel unbekannt, sagt die Karte das, statt dir einen
	Mangel zu melden.
</p>

<h2>Jahresbilanz</h2>
<p>
	Am 31. Dezember öffnet sich dein Jahr als Geschichte: was du am häufigsten erfasst hast, wie sich
	dein Gewicht entwickelt hat, deine längste Serie und mehr. Dafür braucht es mindestens 60 erfasste
	Tage. Du findest sie bis Ende Januar auf Heute und später in der Übersicht der Einblicke. Am
	Schluss kannst du ein Bild zum Teilen machen, und du wählst, was darauf steht.
</p>

<h2 id="studies">Die Studien hinter den Einblicken</h2>
<p>
	Einige Karten stützen sich auf veröffentlichte Forschung oder amtliche Tabellen. Das sind sie, und
	das übernehmen wir daraus. Alles andere, etwa Essen &amp; Schlaf, Essenszeiten &amp; Gewicht oder
	Wochentag vs Wochenende, vergleicht nur deine eigenen Tage miteinander. Dahinter steht keine
	Studie. Die Fachartikel sind auf Englisch.
</p>

<h3>Erhaltungskalorien und geschätzter TDEE</h3>
<p>
	Was du verbrauchst, ergibt sich aus dem, was du gegessen hast, und wie sich dein Gewicht
	entwickelt hat. Wie genau das überhaupt geht und warum es dafür rund vier Wochen mit Messungen
	braucht, steht in der ersten Arbeit. Die 7700 kcal für ein Kilo Gewicht stammen aus der zweiten,
	die auch zeigt, dass die Zahl für schwerere Menschen besser stimmt als für schlanke.
</p>
<ul>
	<Study id="energy-intake" />
	<Study id="energy-per-kg" />
</ul>

<h3>Gewichtsprognose</h3>
<p>
	Die Kurve flacht mit der Zeit ab, weil ein leichterer Körper weniger verbraucht: rund 22 kcal
	weniger pro Tag für jedes verlorene Kilo.
</p>
<ul>
	<Study id="energy-imbalance" />
</ul>

<h3>Protein pro Tag</h3>
<p>
	Der Bereich von 1,2 bis 2,2 g pro Kilo Körpergewicht, mit dem grössten Teil des Nutzens bei rund
	1,6 g für alle, die Krafttraining machen.
</p>
<ul>
	<Study id="protein-strength" />
	<Study id="protein-muscle" />
</ul>

<h3>Koffein &amp; Schlaf</h3>
<p>
	In der Studie störten 100 mg Koffein bis 4 Stunden vor dem Schlafen den Schlaf nicht, 400 mg taten
	es noch 12 Stunden davor. Was wir für Mengen dazwischen vorschlagen, ist eine Schätzung, gestützt
	auf beide Arbeiten.
</p>
<ul>
	<Study id="caffeine-trial" />
	<Study id="caffeine-review" />
</ul>

<h3>Nährstoff-Versorgung und die Grenze für Natrium</h3>
<p>
	Die empfohlenen Mengen zu den Referenzwerten, die du wählst. Bei den Schweizer Werten stammt die
	Menge, unter der eine Zufuhr als zu tief gilt, von der Europäischen Behörde für
	Lebensmittelsicherheit (EFSA).
</p>
<ul>
	<Study id="reference-us" />
	<Study id="reference-ch" />
	<Study id="reference-efsa" />
</ul>

<h3>Omega-6/3-Verhältnis</h3>
<p>
	Die Karte zeigt dein Verhältnis ohne Urteil. FAO und WHO, die EFSA und die nordischen Länder
	setzen dafür kein Ziel, und die American Heart Association kam zum Schluss, dass weniger Omega-6
	dem Herzen eher schadet als nützt. Deshalb wird jede der beiden Fettsäuren mit ihrer eigenen
	empfohlenen Menge verglichen.
</p>
<ul>
	<Study id="omega-aha" />
	<Study id="omega-fao" />
	<Study id="omega-efsa" />
	<Study id="omega-nordic" />
</ul>

<h3>Entzündungsindex</h3>
<p>
	Wie stark jeder Nährstoff zählt und mit welcher durchschnittlichen Zufuhr deine verglichen wird.
	Wir können nur die Nährstoffe einbeziehen, zu denen deine Lebensmittel Werte haben. Der Wert ist
	deshalb gröber als in der Arbeit.
</p>
<ul>
	<Study id="inflammatory-index" />
</ul>

<h3>Verarbeitungsgrad</h3>
<p>Die vier NOVA-Gruppen, von unverarbeitet bis hochverarbeitet.</p>
<ul>
	<Study id="ultra-processed" />
</ul>

<h3>Thermischer Effekt</h3>
<p>
	Wie viel Energie für die Verdauung draufgeht: viel bei Protein, weniger bei Kohlenhydraten, kaum
	etwas bei Fett.
</p>
<ul>
	<Study id="thermogenesis" />
</ul>

<h3>Ausgewogenheit im Menüplan</h3>
<p>
	Wie viel von jeder Lebensmittelgruppe in eine Woche gehört. Siehe
	<a href="/help/meal-plan">Menüplan &amp; Einkaufsliste</a>.
</p>
<ul>
	<Study id="diet-ch-de" />
</ul>

<p>
	Nichts davon ersetzt den Rat einer Ärztin, eines Arztes oder einer Ernährungsberatung, vor allem
	wenn du krank oder schwanger bist oder eine Essstörung hattest.
</p>
