import SwiftUI
import WidgetKit

@main
struct WatchComplicationBundle: WidgetBundle {
    var body: some Widget {
        CalorieRingComplication()
        ProteinComplication()
        MacrosComplication()
        WeightComplication()
        QuickLogComplication()
    }
}
