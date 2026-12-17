"""Drawable shield inlay. All contours in the shield's calibrated paint plane."""
import cv2
import numpy as np


def tree():
    # Use tapered quadratic strokes to keep the trunk and branches continuous.
    shape = (1800, 1800)
    white = np.zeros(shape, 'uint8')
    lines = np.zeros_like(white)
    def point(xy): return np.rint(np.array(xy) * 2).astype('i')
    def stroke(target, a, b, c, r1, r2):
        t = np.linspace(0,1,128)[:,None]
        curve = (1-t)**2*a + 2*t*(1-t)*b + t**2*c
        for xy,r in zip(curve, np.linspace(r1, r2, len(curve))):
            cv2.circle(target, point(xy), max(1,round(r*2)), 255, -1)
    stroke(white,[441,495],[431,394],[439,215],25,5)
    for i in (-1,1):
        def P(x,y): return [439+i*x,y]
        for a,b,c,r in [((2,464),(4,383),(90,390),20),((1,403),(7,332),(133,298),15),
                        ((7,347),(33,289),(73,230),8),((39,327),(79,324),(110,350),5),
                        ((48,317),(52,262),(80,265),5),((21,402),(55,374),(82,432),6),
                        ((92,309),(129,291),(160,331),5),((34,338),(34,300),(23,280),4)]:
            stroke(white,P(*a),P(*b),P(*c),r,2)
        for a,b,c,r in [((7,479),(24,538),(124,535),15),((8,497),(35,549),(132,570),12),
                        ((4,492),(17,556),(97,587),12),((8,508),(40,549),(57,618),10),
                        ((3,500),(13,551),(9,636),10),((76,534),(101,542),(105,558),3),
                        ((43,573),(68,593),(80,604),4),((16,570),(41,581),(32,615),4)]:
            stroke(white,P(*a),P(*b),P(*c),r,1)
        stroke(lines,P(12,500),P(2,483),P(12,423),2,1)
        stroke(lines,P(4,524),P(17,554),P(48,575),2,1)
        stroke(lines,P(7,420),P(9,383),P(64,390),2,1)
        stroke(lines,P(6,378),P(11,347),P(56,332),2,1)
        for x,y in [(37,332),(75,370),(30,278),(126,329),(117,349)]:
            cv2.circle(white,point(P(x,y)),14,255,-1)
    def leaf(start, end, width):
        a = np.array(start)
        d = np.subtract(end,a)
        perp = np.array([-d[1],d[0]])/np.linalg.norm(d)*width
        def at(u,v=0): return a+u*d+v*perp
        stroke(white,a,at(.55),at(.93),4,7)
        for sign in (1,-1):
            for level,scale in [(.09,.64),(.28,.92),(.49,1),(.67,.74)]:
                stroke(white,at(level),at(level+.04,sign*scale*.48),at(level+.17,sign*scale*.72),
                       width*.37, width*.27)
                stroke(lines,at(level+.025),at(level+.12,sign*.34*scale),at(level+.173,sign*.64*scale),1.75,.8)
        stroke(white,at(.76),at(.86),at(.93),width*.41,width*.25)
        stroke(lines,a,at(.54),at(.95),2.35,1)
    for a,b,r in [((438,262),(436,141),39),((389,269),(331,182),42),((351,313),(246,265),44),
                  ((347,382),(240,388),43),((391,395),(330,457),29),((487,269),(535,188),40),
                  ((522,312),(599,266),42),((524,384),(616,391),43),((491,398),(548,455),30)]:
        leaf(a,b,r)
    def reduce(arr):return cv2.resize(arr.astype('f'),(900,900),interpolation=cv2.INTER_AREA)
    # Distances in pixels, positive in the ivory; settings, enamel and metal
    # share the very same contour for albedo, height, roughness and metalness.
    inside = cv2.distanceTransform(white,cv2.DIST_L2,5)
    outside = cv2.distanceTransform(255-white,cv2.DIST_L2,5)
    dist=reduce((inside-outside)*.5)
    veins=reduce(cv2.GaussianBlur(lines,(0,0),1.5))/255
    return dist,veins
