<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Lege deine täglichen Ziele fest</h2>
<p>
	Öffne <strong>Ziele</strong> (in den Apps <strong>Mehr › Tagesziele</strong>) und lege fest, wie
	viele Kalorien du pro Tag essen willst und wie sie sich auf Protein, Kohlenhydrate und Fett
	verteilen. Jeder Tag, jedes Diagramm und jeder Vorschlag wird an diesen Zahlen gemessen. Du kannst
	sie jederzeit ändern. Wenn du nicht weisst, wie viel du brauchst, beginne mit einer Schätzung und
	lass es nach ein paar Wochen den <a href="/help/goals-maintenance">Erhaltungskalorienrechner</a> aus
	deinen eigenen Daten berechnen.
</p>

<h2>Erfasse deine erste Mahlzeit</h2>
<p>
	Du startest auf <strong>Heute</strong>. Tippe auf das Plus neben einer Mahlzeit, wähle ein
	Lebensmittel, und es ist erfasst.
</p>

<HelpShot
	name="today"
	alt="Die Seite Heute mit den übrigen Kalorien, den Makros und den Mahlzeiten des Tages"
	marks={['left', 'macros', 'add', 'log', 'days', 'layout', 'more']}
>
	<li>
		<strong>Was übrig ist.</strong> So viele Kalorien kannst du heute noch essen. Stattdessen kannst
		du dir die gegessenen Kalorien oder das Budget zeigen lassen: Einstellungen › Personalisierung ›
		<strong>Große Zahl auf Heute</strong>.
	</li>
	<li><strong>Makros.</strong> Bisher gegessen im Vergleich zum Ziel, in Gramm.</li>
	<li><strong>Plus neben einer Mahlzeit.</strong> Erfasst direkt in diese Mahlzeit.</li>
	<li>
		<strong>Essen erfassen.</strong> Dasselbe, von überall in der App. Am Computer ist es die schwarze
		Schaltfläche an der Seite.
	</li>
	<li>
		<strong>Pfeile.</strong> Gehe zu einem früheren Tag, um ihn anzusehen oder nachzutragen.
	</li>
	<li><strong>Layout.</strong> Wähle, was Heute zeigt.</li>
	<li><strong>Mehr.</strong> Alles, was keinen eigenen Tab hat, und die Einstellungen.</li>
</HelpShot>

<p>
	Noch nichts in deiner Lebensmitteldatenbank? Scanne einen Barcode oder suche auf demselben
	Bildschirm, siehe <a href="/help/scanning">Scannen</a>.
</p>

<h2 id="layout">Richte Heute nach deinen Wünschen ein</h2>
<p>
	Heute kann mehr zeigen als deine Mahlzeiten: ein Kaloriendiagramm, Favoriten, Rezeptvorschläge,
	Supplemente, Gewicht, Schlaf, Fasten, Wasser, Aktivität und eine Notiz zum Tag. Öffne das Layout
	auf Heute über das Symbol mit den Reglern, im Web unter Einstellungen › Personalisierung ›
	<strong>Dashboard-Layout</strong>.
</p>

<HelpShot
	name="dashboard-layout"
	alt="Das Dashboard-Layout: oben „Wie war’s?“, darunter die Bereiche mit Schaltern und Griffen"
	marks={['question', 'switch', 'order']}
>
	<li>
		<strong>Wie war’s?</strong> Die Frage nach der grössten noch unbewerteten Mahlzeit von gestern. Sie
		steht immer ganz oben; schalte sie aus, wenn du nicht gefragt werden willst.
	</li>
	<li><strong>Schalter.</strong> Zeigt oder versteckt einen Bereich.</li>
	<li><strong>Griff.</strong> Ziehe daran, um die Reihenfolge zu ändern.</li>
</HelpShot>

<h2>Orientierung in der App</h2>
<p>
	Am Computer findest du alles in der Liste links. Auf dem Handy zeigt die Leiste unten die
	wichtigsten Seiten, und unter <strong>Mehr</strong> ist der Rest:
</p>
<ul>
	<li>
		<strong>Heute, Menüplan, Einkaufsliste, Favoriten, Verlauf</strong>: was du isst, Tag für Tag.
	</li>
	<li>
		<strong>Lebensmittel, Rezepte, Rezeptvorschläge, Supplemente, Fasten, KI-Aufgaben</strong>: was
		du erfassen kannst.
	</li>
	<li>
		<strong>Einblicke, Ziele, Gewicht, Schlaf, Erhaltung</strong>: wie es läuft. In den Apps heissen
		die Einblicke <strong>Auswertungen</strong>.
	</li>
	<li><strong>Hilfe, Einstellungen</strong>: dieses Hilfe-Center und deine Einstellungen.</li>
</ul>
<p>In der Android-App wählst du die Tabs selbst unter Mehr › <strong>Navigationstabs</strong>.</p>

<h2>Schütze dein Konto</h2>
<p>
	Im Web zeigt Einstellungen › <strong>Anmeldung und Sicherheit</strong>, wie du dich anmelden
	kannst. Dort verbindest du einen weiteren Anbieter, fügst einen Passkey hinzu oder schaltest die
	Zwei-Faktor-Anmeldung mit einer Authenticator-App ein.
</p>
