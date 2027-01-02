<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Gewicht</h2>
<p>
	Dein Gewicht schwankt innert Tagen um ein Kilo und mehr, das meiste davon ist Wasser. Wiege dich
	oft, am besten am Morgen, und achte auf den Trend statt auf eine einzelne Zahl.
</p>

<HelpShot
	name="weight"
	alt="Die Seite Gewicht mit dem letzten Wert, der Prognose, dem Ziel und dem Trend"
	marks={['add', 'trend', 'projected', 'target', 'range']}
>
	<li><strong>Plus.</strong> Erfasst dein Gewicht.</li>
	<li><strong>Richtung.</strong> Ob du ab- oder zunimmst oder stabil bist, pro Woche.</li>
	<li><strong>Prognose.</strong> Wo dein Gewicht landet, wenn es so weitergeht.</li>
	<li>
		<strong>Gewichtsziel.</strong> Dein Zielgewicht mit Datum und wie viel noch fehlt. In den Apps
		legst du es hier fest, im Web bei den <a href="/help/goals-maintenance">Zielen</a>.
	</li>
	<li>
		<strong>Zeitraum.</strong> Wie weit das Diagramm zurückgeht. Die dünne Linie ist, was du gewogen hast,
		die kräftige der Trend.
	</li>
</HelpShot>

<h2>Schlaf</h2>
<p>Erfasse eine Nacht auf der Seite <strong>Schlaf</strong> oder auf Heute.</p>

<HelpShot
	name="sleep-log"
	alt="Das Formular, um eine Nacht zu erfassen"
	marks={['date', 'duration', 'quality', 'times']}
>
	<li><strong>Datum.</strong> Der Morgen, an dem du aufgewacht bist.</li>
	<li><strong>Dauer.</strong> Wie lange du geschlafen hast.</li>
	<li><strong>Qualität.</strong> Wie gut es war, von 1 bis 10.</li>
	<li>
		<strong>Zubett- und Aufwachzeit.</strong> Schalte sie ein, um stattdessen beide Zeiten einzugeben.
		Die Dauer wird dann berechnet. Auswertungen, die dein Essen mit deiner Schlafenszeit vergleichen,
		brauchen sie.
	</li>
</HelpShot>

<h2>Supplemente</h2>
<p>
	Die Seite <strong>Supplemente</strong> zeigt, was heute fällig ist. Dieselbe Checkliste kannst du auf
	Heute zeigen. Wenn du eines abhakst, werden auch seine Nährstoffe erfasst, falls du welche angegeben
	hast.
</p>

<HelpShot
	name="supplements"
	alt="Die Checkliste der heutigen Supplemente"
	marks={['history', 'add', 'edit', 'check']}
>
	<li><strong>Verlauf.</strong> Was du an welchem Tag genommen hast.</li>
	<li><strong>Plus.</strong> Fügt ein Supplement hinzu.</li>
	<li><strong>Bearbeiten.</strong> Ändert Dosis, Zeitplan oder Erinnerungen.</li>
	<li><strong>Kästchen.</strong> Markiert es für heute als genommen.</li>
</HelpShot>

<p>Beim Hinzufügen wählst du, an welchen Tagen ein Supplement fällig ist:</p>

<HelpShot
	name="supplement-schedule"
	alt="Der Zeitplan eines neuen Supplements"
	marks={['repeats', 'every', 'next', 'time', 'reminders']}
>
	<li>
		<strong>Wiederholung.</strong> In Tagen, in Wochen mit den Wochentagen deiner Wahl oder in Monaten
		mit den Monatstagen deiner Wahl.
	</li>
	<li>
		<strong>Alle.</strong> Jeden Tag, jeden dritten Tag, jede zweite Woche und so weiter. Ab 2 wählst
		du auch, wann es beginnt.
	</li>
	<li>
		<strong>Nächste Einnahme.</strong> Fasst den Zeitplan zusammen und nennt den nächsten Tag.
	</li>
	<li><strong>Tageszeit.</strong> Morgens, mittags oder abends, zum Ordnen der Checkliste.</li>
	<li>
		<strong>Erinnerungen.</strong> Eine oder mehrere Uhrzeiten, zu denen du eine Mitteilung bekommst.
	</li>
</HelpShot>

<h2>Wasser, Aktivität und Notizen</h2>
<p>
	Wasser, die bei Aktivität verbrannten Kalorien und eine Notiz gehören zu einem Tag. Du trägst sie
	in ihren Bereichen auf Heute ein oder auf der Seite eines früheren Tages. Dein tägliches
	Wasserziel steht in den Einstellungen.
</p>

<h2>Fasten</h2>
<p>
	Starte eine Fastenzeit auf der Seite <strong>Fasten</strong>, und sie läuft als Timer, bis du sie
	beendest.
</p>

<HelpShot
	name="fasting"
	alt="Eine laufende Fastenzeit mit Timer, Start und Ziel"
	marks={['start', 'target', 'notification', 'history', 'end']}
>
	<li>
		<strong>Gestartet.</strong> Hast du vergessen, den Timer zu starten? Ändere hier die Uhrzeit.
	</li>
	<li>
		<strong>Ziel.</strong> Wie lange du fasten willst. Du kannst es ändern, während der Timer läuft.
	</li>
	<li>
		<strong>Benachrichtigung.</strong> Zeigt die laufende Fastenzeit auf dem Sperrbildschirm.
		<Badge variant="outline">Android</Badge>
	</li>
	<li>
		<strong>Verlauf.</strong> Alle beendeten Fastenzeiten. Tippe auf eine, um sie zu korrigieren.
	</li>
	<li><strong>Fasten beenden.</strong> Speichert sie im Verlauf.</li>
</HelpShot>

<p>
	Du hast absichtlich nichts gegessen? Markiere den Tag als <strong>Fastentag</strong>. Dann zählt
	er in den Statistiken mit null Kalorien und nicht als Tag, an dem du das Erfassen vergessen hast.
	Wenn du eine Fastenzeit beendest, geschieht das von selbst.
</p>
