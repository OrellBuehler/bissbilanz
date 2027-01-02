<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Tagesziele</h2>
<p>
	Lege ein Kalorienziel für den Tag fest und verteile es auf Protein, Kohlenhydrate und Fett. Heute,
	die Kalender und die Einblicke messen jeden Tag an diesen Zahlen. Im Web ist das die Seite
	<strong>Ziele</strong>, in den Apps <strong>Mehr › Tagesziele</strong>.
</p>

<HelpShot
	name="goals"
	alt="Die Tagesziele mit Kalorien, Makro-Reglern, Referenzwerten und Aktivitätskalorien"
	marks={['calories', 'macros', 'save', 'reference', 'workouts']}
>
	<li><strong>Kalorien.</strong> Dein Ziel für einen Tag.</li>
	<li>
		<strong>Makros.</strong> Verteile die Kalorien auf Protein, Kohlenhydrate und Fett. Zusammen müssen
		sie 100% ergeben. Ballaststoffe haben ein eigenes Ziel.
	</li>
	<li><strong>Speichern.</strong> Vorher ändert sich nichts.</li>
	<li>
		<strong>Referenzwerte.</strong> Die empfohlenen Mengen an Vitaminen und Mineralstoffen, mit
		denen die <a href="/help/insights">Einblicke</a> vergleichen: aus den USA, aus der Schweiz oder deine
		eigenen. Im Web findest du sie in den Einstellungen.
	</li>
	<li><strong>Aktivität.</strong> Gibt dir an aktiven Tagen mehr zu essen, siehe unten.</li>
</HelpShot>

<p>
	Du kannst auch ein Zielgewicht mit Datum festlegen. Die Seite
	<a href="/help/body-tracking">Gewicht</a> zeigt dann, wie viel noch fehlt und wann du dort bist, wenn
	es so weitergeht.
</p>

<h2 class="mb-3 mt-8 text-xl font-semibold">Aktivitätskalorien anrechnen</h2>
<p class="mb-6">
	<strong>Ziele um Aktivitätskalorien erhöhen</strong>, auf derselben Seite, gibt dir an aktiven
	Tagen mehr zu essen. Protein, Kohlenhydrate, Fett und Ballaststoffe steigen im gleichen
	Verhältnis, deine Verteilung bleibt also gleich. <strong>Anrechnungsanteil</strong> bestimmt, wie viel
	der verbrannten Kalorien zählt: Bei 50% ergeben 400 verbrannte kcal 200 kcal mehr. Stammt dein Ziel
	aus deinen Erhaltungskalorien, ist dein übliches Training schon drin. Nimm dann einen tieferen Anteil.
</p>
<p>
	Überall, wo das Budget eines Tages steht, ist es das erhöhte: unter Heute, bei vergangenen Tagen,
	beim Erfassen, in den Rezeptvorschlägen, in den Widgets und auf der Uhr. Heute zeigt auch, wie
	viel dazukam, zum Beispiel «+200 Aktivität». Zielerreichung und Kalender messen jeden Tag an
	seinem eigenen erhöhten Ziel. Die Erhaltungskalorien ändern sich nicht: Sie ergeben sich aus dem,
	was du gegessen hast, und wie sich dein Gewicht entwickelt hat.
</p>
<h3 class="flex items-center gap-2">
	Aktivität vom Handy
	<Badge variant="outline">iPhone</Badge>
	<Badge variant="outline">Android</Badge>
</h3>
<p>
	Die Apps können die Aktivitätskalorien eines Tages aus Apple Health oder Health Connect
	übernehmen: nur die deiner Trainings oder die ganze Aktivitätsenergie samt Alltagsbewegung (<strong
		>Was zählt</strong
	>
	in den Health-Einstellungen). Im Web trägst du sie im Bereich
	<strong>Aktivität</strong> eines Tages ein. Der Wert wird mit dem Tag gespeichert, so sehen alle Geräte
	dasselbe Budget. Einen Wert, den du selbst eingetragen hast, ersetzt ein Import nie.
</p>

<h2>Erhaltungskalorien</h2>
<p>
	Die Seite <strong>Erhaltung</strong> berechnet, wie viele Kalorien du brauchst, um dein Gewicht zu halten.
	Sie nimmt dafür keine Formel mit Alter und Grösse, sondern das, was du erfasst hast, und wie sich dein
	Gewicht entwickelt hat: Wenn du 2000 kcal am Tag gegessen und abgenommen hast, verbrauchst du mehr als
	2000.
</p>

<HelpShot
	name="maintenance"
	alt="Der Erhaltungskalorienrechner mit Ergebnis und Bereich"
	marks={['period', 'ratio', 'result', 'range']}
>
	<li>
		<strong>Zeitraum.</strong> Wie viele Wochen zurückgeschaut wird. Vier oder mehr geben ein ruhigeres
		Ergebnis als zwei. Im Web kannst du auch die Daten selbst wählen.
	</li>
	<li>
		<strong>Muskeln und Fett.</strong> Wie viel der Gewichtsänderung Muskeln waren. Das zählt, weil ein
		Kilo Fett rund viermal so viel Energie enthält wie ein Kilo Muskeln. Wenn du es nicht weisst, lass
		es bei 30 und 70%.
	</li>
	<li><strong>Ergebnis.</strong> Was du im Schnitt pro Tag verbraucht hast.</li>
	<li>
		<strong>Wahrscheinlich zwischen.</strong> Wie sicher das Ergebnis ist. Je öfter du dich wiegst, desto
		enger wird der Bereich.
	</li>
</HelpShot>

<p>
	Die Schätzung ist nur so gut wie dein Tagebuch. Haben zu viele Tage keine Einträge, erscheint ein
	Hinweis. Rechne alle paar Wochen neu, denn dein Verbrauch ändert sich mit deinem Gewicht. Die
	Studien dahinter stehen unter
	<a href="/help/insights#studies">Einblicke &amp; Statistiken</a>.
</p>
