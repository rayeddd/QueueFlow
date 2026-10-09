import html

def make_html_label(title, attributes):
    rows = ""
    for attr in attributes:
        is_pk = "PK" in attr
        is_fk = "FK" in attr
        icon = "🔑 " if is_pk else ("🔗 " if is_fk else "")
        bold_start = "<b>" if is_pk else ""
        bold_end = "</b>" if is_pk else ""
        
        parts = attr.split(":", 1)
        name = parts[0]
        dtype = parts[1] if len(parts) > 1 else ""
        
        rows += f'<tr><td style="border:1px solid #ccc; padding:4px;">{icon}{bold_start}{html.escape(name)}{bold_end}</td><td style="border:1px solid #ccc; padding:4px; color:#666;">{html.escape(dtype)}</td></tr>'
        
    table = f'''<table style="width:100%; border-collapse:collapse; font-family:Helvetica,Arial,sans-serif; font-size:12px;">
    <thead>
        <tr><th colspan="2" style="background-color:#f0f0f0; border:1px solid #ccc; padding:8px; text-align:center;"><b>{title}</b></th></tr>
    </thead>
    <tbody>
        {rows}
    </tbody>
    </table>'''
    return html.escape(table)

entities = {
    "USER": {
        "x": 450, "y": 550, "w": 250, "h": 160,
        "attrs": ["PK userId: string", "displayName: string", "email: string", "phoneNumber: string", "createdAt: timestamp"]
    },
    "EVENT": {
        "x": 50, "y": 30, "w": 250, "h": 370,
        "attrs": ["PK eventId: string", "FK hostUserId: string", "hostDisplayName: string", "title: string", "description: string", "category: string", "status: string", "supportedModes: array", "coverImageUrl: string", "youtubeVideoUrl: string", "location: composite", "schedule: composite", "defaultQueueConfig: composite", "defaultApptConfig: composite", "intakeSchema: composite", "createdAt: timestamp", "updatedAt: timestamp"]
    },
    "SESSION": {
        "x": 450, "y": 30, "w": 250, "h": 210,
        "attrs": ["PK sessionId: string", "FK eventId: string", "date: string", "status: string", "effectiveQueueConfig: composite", "effectiveApptConfig: composite", "queueState: composite", "createdAt: timestamp", "updatedAt: timestamp"]
    },
    "TICKET": {
        "x": 850, "y": 30, "w": 250, "h": 350,
        "attrs": ["PK ticketId: string", "FK sessionId: string", "FK userId: string (opt)", "type: string", "status: string", "recoverySecretHash: string", "attendeeSnapshot: composite", "intakeResponseSnapshot: composite", "queueData: composite", "apptData: composite", "FK rescheduledFromTicketId: string (opt)", "FK rescheduledToTicketId: string (opt)", "createdAt: timestamp", "calledAt: timestamp", "checkedInAt: timestamp", "resolvedAt: timestamp"]
    },
    "COMMENT": {
        "x": 50, "y": 450, "w": 250, "h": 150,
        "attrs": ["PK commentId: string", "FK eventId: string", "FK authorId: string", "authorDisplayName: string", "text: string", "createdAt: timestamp"]
    },
    "ANNOUNCEMENT": {
        "x": 450, "y": 280, "w": 250, "h": 180,
        "attrs": ["PK announcementId: string", "FK eventId: string", "FK targetSessionId: string (opt)", "FK authorId: string", "text: string", "metrics: composite", "createdAt: timestamp"]
    },
    "REACTION": {
        "x": 850, "y": 600, "w": 250, "h": 100,
        "attrs": ["PK/FK announcementId: string", "PK/FK userId: string", "type: string"]
    },
    "RATING": {
        "x": 850, "y": 430, "w": 250, "h": 140,
        "attrs": ["PK/FK ticketId: string", "FK userId: string (opt)", "score: number", "comment: string", "createdAt: timestamp"]
    }
}

edges = [
    # (src, tgt, startA, endA, label, exX, exY, enX, enY)
    ("USER", "EVENT", "ERone", "ERzeroToMany", "hosts", 0, 0.2, 1, 0.6),
    ("USER", "COMMENT", "ERone", "ERzeroToMany", "authors", 0, 0.5, 1, 0.5),
    ("USER", "ANNOUNCEMENT", "ERone", "ERzeroToMany", "authors", 0.5, 0, 0.5, 1),
    ("USER", "REACTION", "ERone", "ERzeroToMany", "reacts", 1, 0.8, 0, 0.8),
    ("USER", "TICKET", "ERzeroToOne", "ERzeroToMany", "attends (opt)", 1, 0.2, 0, 0.8),
    ("USER", "RATING", "ERzeroToOne", "ERzeroToMany", "reviews (opt)", 1, 0.5, 0, 0.5),
    
    ("EVENT", "SESSION", "ERone", "ERzeroToMany", "has", 1, 0.2, 0, 0.2),
    ("EVENT", "COMMENT", "ERone", "ERzeroToMany", "has", 0.5, 1, 0.5, 0),
    ("EVENT", "ANNOUNCEMENT", "ERone", "ERzeroToMany", "has", 1, 0.8, 0, 0.2),
    
    ("SESSION", "TICKET", "ERone", "ERzeroToMany", "has", 1, 0.2, 0, 0.2),
    ("SESSION", "ANNOUNCEMENT", "ERzeroToOne", "ERzeroToMany", "targets (opt)", 0.5, 1, 0.5, 0),
    
    ("ANNOUNCEMENT", "REACTION", "ERone", "ERzeroToMany", "has", 1, 0.8, 0, 0.2),
    
    ("TICKET", "RATING", "ERone", "ERzeroToOne", "has", 0.5, 1, 0.5, 0),
    ("TICKET", "TICKET", "ERzeroToOne", "ERzeroToOne", "Original \u2192 Replacement", 1, 0.3, 1, 0.7)
]

xml = """<mxfile host="Electron" modified="2023-10-24T12:00:00.000Z" agent="Mozilla/5.0" version="22.0.4" type="device">
  <diagram id="QUEUEFLOW_ERD" name="QueueFlow Logical ERD">
    <mxGraphModel dx="1169" dy="827" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
"""

xml += """        <mxCell id="title" value="&lt;h1&gt;QueueFlow — Entity-Relationship Diagram (Logical)&lt;/h1&gt;" style="text;html=1;strokeColor=none;fillColor=none;align=center;verticalAlign=middle;whiteSpace=wrap;rounded=0;" vertex="1" parent="1">
          <mxGeometry x="284.5" y="5" width="600" height="30" as="geometry" />
        </mxCell>
"""

for name, data in entities.items():
    label = make_html_label(name, data["attrs"])
    xml += f"""        <mxCell id="{name}" value="{label}" style="whiteSpace=wrap;html=1;rounded=1;shadow=1;strokeColor=#666666;fillColor=#ffffff;" vertex="1" parent="1">
          <mxGeometry x="{data['x']}" y="{data['y']}" width="{data['w']}" height="{data['h']}" as="geometry" />
        </mxCell>
"""

for i, edge in enumerate(edges):
    src, tgt, startArrow, endArrow, label, exX, exY, enX, enY = edge
    edge_id = f"edge_{i}"
    style = f"startArrow={startArrow};endArrow={endArrow};edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;entryX={enX};entryY={enY};entryDx=0;entryDy=0;exitX={exX};exitY={exY};exitDx=0;exitDy=0;"
    
    xml += f"""        <mxCell id="{edge_id}" style="{style}strokeColor=#333333;strokeWidth=1.5;" edge="1" parent="1" source="{src}" target="{tgt}">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
"""
    if label:
        xml += f"""        <mxCell id="label_{edge_id}" value="{html.escape(label)}" style="edgeLabel;html=1;align=center;verticalAlign=middle;resizable=0;points=[];backgroundColor=#ffffff;" vertex="1" connectable="0" parent="{edge_id}">
          <mxGeometry x="0" y="0" relative="1" as="geometry">
            <mxPoint as="offset" />
          </mxGeometry>
        </mxCell>
"""

xml += """      </root>
    </mxGraphModel>
  </diagram>
</mxfile>"""

with open("database/erd/queueflow-erd.drawio", "w", encoding="utf-8") as f:
    f.write(xml)

print("Generated database/erd/queueflow-erd.drawio")
